package dev.dragclient.v1_8_9;

import dev.dragclient.core.DragClient;
import dev.dragclient.core.modules.visual.VisualTweaks;
import dev.dragclient.core.util.Log;
import dev.dragclient.core.util.MathUtil;
import dev.dragclient.core.util.Time;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gl.Framebuffer;
import net.minecraft.client.gl.GlUniform;
import net.minecraft.client.gl.PostProcessShader;
import net.minecraft.client.gl.ShaderEffect;
import net.minecraft.client.resource.ResourceMetadataProvider;
import net.minecraft.resource.Resource;
import net.minecraft.resource.ResourceManager;
import net.minecraft.util.Identifier;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.List;
import java.util.Set;

/**
 * Frame-blending motion blur on 1.8.9. The post effect, program and both shaders are generated
 * in memory (so no resource pack is needed). The program samples the current frame and the
 * previous target and outputs {@code mix(current, previous, Blend)}; Blend is updated from the
 * frame time every frame instead of rebuilding the JSON.
 */
public final class MotionBlur189 {
    private static final Identifier ID = new Identifier("dragclient", "shaders/post/motion_blur.json");
    private static final String PROGRAM = "drag_motion_blur";
    private static final Identifier PROGRAM_JSON = new Identifier("shaders/program/" + PROGRAM + ".json");
    private static final Identifier PROGRAM_VSH = new Identifier("shaders/program/" + PROGRAM + ".vsh");
    private static final Identifier PROGRAM_FSH = new Identifier("shaders/program/" + PROGRAM + ".fsh");

    private static final String POST_JSON = "{\"targets\":[\"swap\",\"previous\"],\"passes\":[]}";

    private static final String VSH = "#version 120\n"
            + "attribute vec4 Position;\n"
            + "uniform mat4 ProjMat;\n"
            + "uniform vec2 InSize;\n"
            + "uniform vec2 OutSize;\n"
            + "varying vec2 texCoord;\n"
            + "void main() {\n"
            + "    vec4 outPos = ProjMat * vec4(Position.xy, 0.0, 1.0);\n"
            + "    gl_Position = vec4(outPos.xy, 0.2, 1.0);\n"
            + "    texCoord = Position.xy / OutSize;\n"
            + "    texCoord.y = 1.0 - texCoord.y;\n"
            + "}\n";

    private static final String FSH = "#version 120\n"
            + "uniform sampler2D DiffuseSampler;\n"
            + "uniform sampler2D PrevSampler;\n"
            + "uniform float Blend;\n"
            + "varying vec2 texCoord;\n"
            + "void main() {\n"
            + "    vec4 current = texture2D(DiffuseSampler, texCoord);\n"
            + "    vec4 previous = texture2D(PrevSampler, texCoord);\n"
            + "    gl_FragColor = vec4(mix(current.rgb, previous.rgb, Blend), 1.0);\n"
            + "}\n";

    private static final String PROGRAM_JSON_TEXT = "{\n"
            + "    \"blend\": { \"func\": \"add\", \"srcrgb\": \"one\", \"dstrgb\": \"zero\" },\n"
            + "    \"vertex\": \"" + PROGRAM + "\",\n"
            + "    \"fragment\": \"" + PROGRAM + "\",\n"
            + "    \"attributes\": [ \"Position\" ],\n"
            + "    \"samplers\": [\n"
            + "        { \"name\": \"DiffuseSampler\" },\n"
            + "        { \"name\": \"PrevSampler\" }\n"
            + "    ],\n"
            + "    \"uniforms\": [\n"
            + "        { \"name\": \"ProjMat\", \"type\": \"matrix4x4\", \"count\": 16, \"values\": ["
            + "1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0] },\n"
            + "        { \"name\": \"InSize\", \"type\": \"float\", \"count\": 2, \"values\": [ 1.0, 1.0 ] },\n"
            + "        { \"name\": \"OutSize\", \"type\": \"float\", \"count\": 2, \"values\": [ 1.0, 1.0 ] },\n"
            + "        { \"name\": \"Blend\", \"type\": \"float\", \"count\": 1, \"values\": [ 0.0 ] }\n"
            + "    ]\n"
            + "}\n";

    private static ShaderEffect effect;
    private static PostProcessShader blurPass;
    private static GlUniform blend;
    private static int width, height;
    private static boolean primed;
    private static boolean failed;

    private MotionBlur189() {}

    public static void render(float tickDelta) {
        VisualTweaks.MotionBlur mb = DragClient.get().modules().get(VisualTweaks.MotionBlur.class);
        MinecraftClient mc = MinecraftClient.getInstance();
        if (mb == null || !mb.isEnabled() || mc.world == null || failed) {
            if (effect != null && (mb == null || !mb.isEnabled())) dispose();
            return;
        }
        if (effect == null || mc.width != width || mc.height != height) build();
        if (effect == null) return;

        // The first frame must not mix with an uninitialised previous target. Blend 0 copies the
        // current frame into the history, then later frames draw the real trail.
        float alpha = primed ? mb.blendAlpha(Time.delta() * 1000f) : 0f;
        if (blend != null) {
            blend.set(MathUtil.clamp(alpha, 0f, 1f));
            blurPass.getProgram().markUniformsDirty();
        }
        effect.render(tickDelta);
        primed = true;
        mc.getFramebuffer().bind(true);
    }

    private static void build() {
        dispose();
        final MinecraftClient mc = MinecraftClient.getInstance();
        final ResourceManager vanilla = mc.getResourceManager();
        ResourceManager rm = new ResourceManager() {
            @Override
            public Set<String> getAllNamespaces() { return vanilla.getAllNamespaces(); }

            @Override
            public Resource getResource(Identifier id) throws IOException {
                String custom = customText(id);
                if (custom != null) return memory(id, custom);
                return vanilla.getResource(id);
            }

            @Override
            public List<Resource> getAllResources(Identifier id) throws IOException {
                String custom = customText(id);
                if (custom != null) return Collections.singletonList(memory(id, custom));
                return vanilla.getAllResources(id);
            }
        };
        try {
            Framebuffer main = mc.getFramebuffer();
            effect = new ShaderEffect(mc.getTextureManager(), rm, main, ID);
            width = mc.width;
            height = mc.height;
            Framebuffer swap = effect.getSecondaryTarget("swap");
            Framebuffer previous = effect.getSecondaryTarget("previous");
            blurPass = effect.addPass(PROGRAM, main, swap);
            blurPass.addAuxTarget("PrevSampler", previous, width, height);
            // Save the blended result for the next frame, then show it.
            effect.addPass("blit", swap, previous);
            effect.addPass("blit", swap, main);
            // setupDimensions gives each pass its projection matrix, so it must run after addPass.
            effect.setupDimensions(width, height);
            blend = blurPass.getProgram().getUniformByNameOrDummy("Blend");
            primed = false;
        } catch (Exception e) {
            Log.error("Motion blur shader failed to load; disabling", e);
            failed = true;
            dispose();
        }
    }

    private static String customText(Identifier id) {
        if (ID.equals(id)) return POST_JSON;
        if (PROGRAM_JSON.equals(id)) return PROGRAM_JSON_TEXT;
        if (PROGRAM_VSH.equals(id)) return VSH;
        if (PROGRAM_FSH.equals(id)) return FSH;
        return null;
    }

    public static void dispose() {
        if (effect != null) effect.disable();
        effect = null;
        blurPass = null;
        blend = null;
        primed = false;
    }

    private static Resource memory(final Identifier id, final String text) {
        return new Resource() {
            @Override public Identifier getId() { return id; }

            @Override public InputStream getInputStream() { return new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8)); }

            @Override public boolean hasMetadata() { return false; }

            @Override public <T extends ResourceMetadataProvider> T getMetadata(String key) { return null; }

            @Override public String getResourcePackName() { return "dragclient"; }
        };
    }
}
