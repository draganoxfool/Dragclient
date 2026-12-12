package dev.dragclient.v1_21_4;

import dev.dragclient.core.DragClient;
import dev.dragclient.core.SelfTest;
import dev.dragclient.core.util.Log;
import net.fabricmc.api.ClientModInitializer;
import net.minecraft.client.Minecraft;
import net.minecraft.client.Screenshot;
import net.minecraft.world.Difficulty;
import net.minecraft.world.level.GameRules;
import net.minecraft.world.level.GameType;
import net.minecraft.world.level.LevelSettings;
import net.minecraft.world.level.WorldDataConfiguration;
import net.minecraft.world.level.levelgen.WorldOptions;
import net.minecraft.world.level.levelgen.presets.WorldPresets;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public class DragClientMod implements ClientModInitializer {
    private static final Logger LOGGER = LoggerFactory.getLogger("DragClient");

    @Override
    public void onInitializeClient() {
        if (System.getProperty("java.awt.headless") == null) System.setProperty("java.awt.headless", "true");
        Log.setSink(new Log.Sink() {
            @Override
            public void log(String level, String message, Throwable t) {
                if ("ERROR".equals(level)) LOGGER.error(message, t);
                else if ("WARN".equals(level)) LOGGER.warn(message, t);
                else LOGGER.info(message);
            }
        });
        DragClient.init(new Platform21());
        SelfTest.install(new SelfTest.Driver() {
            @Override
            public void screenshot(String name) {
                Minecraft mc = Minecraft.getInstance();
                Screenshot.grab(mc.gameDirectory, name + ".png", mc.getMainRenderTarget(), msg -> {});
            }

            @Override
            public void auditMixins() {
                org.spongepowered.asm.mixin.MixinEnvironment.getCurrentEnvironment().audit();
            }

            @Override
            public void createWorld(String name) {
                String level = name + "-" + System.currentTimeMillis();
                LevelSettings settings = new LevelSettings(level, GameType.CREATIVE, false, Difficulty.PEACEFUL, true,
                        new GameRules(WorldDataConfiguration.DEFAULT.enabledFeatures()), WorldDataConfiguration.DEFAULT);
                // -Ddragclient.selftest.terrain=true: real terrain instead of superflat (for promo shots).
                boolean terrain = Boolean.getBoolean("dragclient.selftest.terrain");
                Minecraft.getInstance().createWorldOpenFlows().createFreshLevel(level, settings,
                        new WorldOptions(4242L, false, false),
                        terrain ? WorldPresets::createNormalWorldDimensions : WorldPresets::createFlatWorldDimensions, null);
            }
        });
    }
}
