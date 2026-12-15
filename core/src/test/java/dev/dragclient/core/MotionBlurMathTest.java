package dev.dragclient.core;

import dev.dragclient.core.modules.visual.MotionBlurMath;
import org.junit.Test;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

public class MotionBlurMathTest {
    /** Simulates the previous-frame contribution and measures how long it stays above 1%. */
    private static float trailMs(float fps, float strength) {
        float frameMs = 1000f / fps;
        float alpha = MotionBlurMath.alpha(strength, frameMs);
        float contribution = 1f;
        int frames = 0;
        while (contribution > 0.01f && frames < 1_000_000) {
            contribution *= alpha;
            frames++;
        }
        return frames * frameMs;
    }

    @Test
    public void trailLengthIsTheSameAt60And144And300Fps() {
        float tolerance = 1000f / 60f + 0.5f; // at most one 60 FPS frame of quantisation
        for (int strength = 1; strength <= 9; strength++) {
            float at60 = trailMs(60f, strength);
            float at144 = trailMs(144f, strength);
            float at300 = trailMs(300f, strength);
            float spread = Math.max(at60, Math.max(at144, at300)) - Math.min(at60, Math.min(at144, at300));
            assertTrue("strength " + strength + " spreads " + spread + " ms (60=" + at60
                    + ", 144=" + at144 + ", 300=" + at300 + ")", spread <= tolerance);
        }
    }

    @Test
    public void alphaUsesPersistenceTimeNotAFrameCount() {
        // One second of frames should decay by the same factor at every frame rate.
        float expected = (float) Math.exp(-1000f / MotionBlurMath.tauMs(6f));
        for (float fps : new float[] {60f, 144f, 300f}) {
            float frameMs = 1000f / fps;
            float decay = 1f;
            int frames = Math.round(fps);
            for (int i = 0; i < frames; i++) decay *= MotionBlurMath.alpha(6f, frameMs);
            assertEquals("fps " + fps, expected, decay, 0.002f);
        }
    }

    @Test
    public void cameraStillLeavesAlmostNoTrail() {
        assertTrue(MotionBlurMath.cameraScale(0f) <= MotionBlurMath.STILL_SCALE + 1e-4f);
        float stillAlpha = MotionBlurMath.alpha(9f, 1000f / 60f) * MotionBlurMath.cameraScale(5f);
        assertTrue("still scene must not ghost: " + stillAlpha, stillAlpha < 0.02f);
    }

    @Test
    public void cameraTurningReachesFullTrail() {
        assertTrue(MotionBlurMath.cameraScale(MotionBlurMath.FULL_DEGREES_PER_SECOND) > 0.99f);
        assertTrue(MotionBlurMath.cameraScale(1000f) > 0.99f);
    }

    @Test
    public void cameraSpeedHandlesYawWrap() {
        float speed = MotionBlurMath.cameraSpeed(359f, 0f, 1f, 0f, 1000f / 60f);
        assertEquals(120f, speed, 0.01f);
    }

    @Test
    public void strengthMapsToMonotonicPersistenceTime() {
        float previous = 0f;
        for (int strength = 1; strength <= 9; strength++) {
            float tau = MotionBlurMath.tauMs(strength);
            assertTrue("tau grows with strength", tau > previous);
            previous = tau;
        }
        assertEquals(15f, MotionBlurMath.tauMs(1f), 1e-4f);
        assertEquals(190f, MotionBlurMath.tauMs(9f), 1e-4f);
    }
}
