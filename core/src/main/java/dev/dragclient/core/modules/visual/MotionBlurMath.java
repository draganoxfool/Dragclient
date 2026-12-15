package dev.dragclient.core.modules.visual;

import dev.dragclient.core.util.MathUtil;

/**
 * Frame-rate independent persistence for the Motion Blur module.
 *
 * <p>The strength is a persistence time (tau, milliseconds), not a per-frame alpha. Each frame
 * computes {@code alpha = exp(-frameMs / tau)}, which makes the trail length depend only on wall
 * time. The alpha cap is applied in the same time domain: {@code 0.92} is the maximum at the
 * 60 FPS reference frame, so 144/300 FPS get a proportionally larger alpha and keep the same
 * decay time. A flat {@code min(alpha, 0.92)} would shorten strong trails at high frame rates.
 */
public final class MotionBlurMath {
    public static final float MIN_STRENGTH = 1f;
    public static final float MAX_STRENGTH = 9f;
    public static final float MIN_TAU_MS = 15f;
    public static final float MAX_TAU_MS = 190f;

    /** The frame time used for the 0.92 cap: 60 FPS. */
    public static final float REFERENCE_FRAME_MS = 1000f / 60f;
    public static final float REFERENCE_MAX_ALPHA = 0.92f;
    private static final float CAP_TAU_MS =
            (float) (-REFERENCE_FRAME_MS / Math.log(REFERENCE_MAX_ALPHA));

    /** Below this angular speed the camera counts as still. */
    public static final float STILL_DEGREES_PER_SECOND = 12f;
    /** At and above this angular speed the trail is at full strength. */
    public static final float FULL_DEGREES_PER_SECOND = 140f;
    /** Fraction of the trail left while the camera is completely still. */
    public static final float STILL_SCALE = 0.02f;

    private MotionBlurMath() {}

    /** Strength 1..9 mapped linearly to a persistence time of 15..190 ms. */
    public static float tauMs(float strength) {
        float s = MathUtil.clamp(strength, MIN_STRENGTH, MAX_STRENGTH);
        return MIN_TAU_MS + (s - MIN_STRENGTH) * (MAX_TAU_MS - MIN_TAU_MS) / (MAX_STRENGTH - MIN_STRENGTH);
    }

    /**
     * Per-frame blend weight for a frame time. Returns 0 for a non-positive frame time so a
     * paused/zero-delta frame cannot freeze the previous image.
     */
    public static float alpha(float strength, float frameMs) {
        if (frameMs <= 0f) return 0f;
        float dt = MathUtil.clamp(frameMs, 0.1f, 250f);
        float tau = tauMs(strength);
        float a = (float) Math.exp(-dt / tau);
        float cap = (float) Math.exp(-dt / CAP_TAU_MS);
        return Math.min(a, cap);
    }

    /** Angular speed of the view in degrees per second, with yaw wrap-around handled. */
    public static float cameraSpeed(float previousYaw, float previousPitch, float yaw, float pitch, float frameMs) {
        if (frameMs <= 0f) return 0f;
        float dy = MathUtil.wrapDegrees(yaw - previousYaw);
        float dp = pitch - previousPitch;
        float degrees = (float) Math.sqrt(dy * dy + dp * dp);
        return degrees * 1000f / MathUtil.clamp(frameMs, 0.1f, 250f);
    }

    /**
     * How much of the trail to keep for a camera angular speed: nearly zero while still,
     * full strength while turning. The smoothstep avoids a hard on/off transition.
     */
    public static float cameraScale(float degreesPerSecond) {
        float t = MathUtil.clamp((degreesPerSecond - STILL_DEGREES_PER_SECOND)
                / (FULL_DEGREES_PER_SECOND - STILL_DEGREES_PER_SECOND), 0f, 1f);
        t = t * t * (3f - 2f * t);
        return STILL_SCALE + (1f - STILL_SCALE) * t;
    }
}
