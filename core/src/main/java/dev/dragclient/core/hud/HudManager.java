package dev.dragclient.core.hud;

import dev.dragclient.core.DragClient;
import dev.dragclient.core.api.GuiRenderer;
import dev.dragclient.core.module.Module;
import dev.dragclient.core.util.Log;

import java.util.ArrayList;
import java.util.List;

/** Renders all enabled HUD elements. */
public final class HudManager {
    private final List<HudElement> elements = new ArrayList<HudElement>();

    public void collect() {
        elements.clear();
        for (Module m : DragClient.get().modules().all()) {
            if (m instanceof HudElement) elements.add((HudElement) m);
        }
    }

    public List<HudElement> elements() { return elements; }

    public void render(GuiRenderer r) {
        if (dev.dragclient.core.modules.utility.UtilityTweaks.AutoHideHud.hidden()) return;
        for (HudElement e : elements) {
            if (!e.isEnabled() || !e.shouldRender()) continue;
            try {
                e.render(r, false);
            } catch (Throwable t) {
                Log.error("HUD element " + e.name() + " failed; disabling it", t);
                e.setEnabled(false);
            }
        }
    }

    public void resetAll() {
        for (HudElement e : elements) e.resetPosition();
        DragClient.get().config().markDirty();
    }
}
