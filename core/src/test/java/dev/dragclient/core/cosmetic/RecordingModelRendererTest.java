package dev.dragclient.core.cosmetic;

import dev.dragclient.core.api.ModelRenderer;
import dev.dragclient.core.tools.RecordingModelRenderer;
import org.junit.Test;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

public class RecordingModelRendererTest {
    /** Counts quads straight from the vertex stream, with no matrix or texture work. */
    private static final class DirectQuadCounter implements ModelRenderer {
        int vertices;
        int quads;

        @Override public void push() {}

        @Override public void pop() {}

        @Override public void translate(float x, float y, float z) {}

        @Override public void rotate(float degrees, float x, float y, float z) {}

        @Override public void scale(float x, float y, float z) {}

        @Override public void begin(int texture, boolean emissive) {}

        @Override
        public void vertex(float x, float y, float z, float u, float v, int argb, float nx, float ny, float nz) {
            vertices++;
            if (vertices % 4 == 0) quads++;
        }

        @Override public void end() {}
    }

    @Test
    public void recordsHatHornsQuadsLikeADirectRender() {
        Cosmetic horns = CosmeticCatalog.get("hat_horns");
        assertNotNull("hat_horns must exist", horns);

        CosmeticContext ctx = new CosmeticContext();
        ctx.white = 1;
        ctx.self = true;
        ctx.age = 0.5f * 20f;

        RecordingModelRenderer recorder = new RecordingModelRenderer();
        horns.render(recorder, ctx, horns.defaultColor);

        DirectQuadCounter direct = new DirectQuadCounter();
        horns.render(direct, ctx, horns.defaultColor);

        assertTrue("hat_horns must draw quads", direct.quads > 0);
        assertEquals("recorded quad count equals direct render", direct.quads, recorder.quadCount());
        assertEquals("recorded quad count equals vertices / 4", direct.quads, recorder.quadCount());
        for (RecordingModelRenderer.Quad quad : recorder.quads()) {
            assertEquals("each quad has four vertices", 4, quad.vertices.length);
        }
    }
}
