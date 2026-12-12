package dev.dragclient.core.cosmetic;

/**
 * Cosmetics are local in Drag Client: there is no store and no account rank, so every cosmetic
 * is available to everyone. This class stays small so menus keep one place to ask.
 */
public final class Entitlements {
    public boolean enforced() { return false; }

    public boolean owns(Cosmetic c) { return true; }

    public boolean supporter() { return false; }

    public boolean media() { return false; }

    public boolean owner() { return false; }

    public boolean listed(Cosmetic c) { return true; }

    public boolean listed(Cosmetic c, long now) { return true; }

    /** No store exists, so there is never a store link. */
    public String storeUrl() { return ""; }

    public void refresh(boolean force) {}
}
