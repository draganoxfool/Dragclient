package dev.dragclient.core.module;

public enum Category {
    HUD("HUD", 0xFF7DD3FC),
    COMBAT("Combat", 0xFFFF5470),
    VISUAL("Visual", 0xFFA78BFA),
    MECHANIC("Mechanic", 0xFFFFB547),
    UTILITY("Utility", 0xFF4DA3FF),
    PERFORMANCE("Performance", 0xFF5BE37A),
    SOCIAL("Social", 0xFF7289DA),
    CLIENT("Client", 0xFFB0B8D0);

    public final String displayName;
    public final int color;

    Category(String displayName, int color) {
        this.displayName = displayName;
        this.color = color;
    }
}
