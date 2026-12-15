package dev.dragclient.core.modules.visual;

import dev.dragclient.core.DragClient;
import dev.dragclient.core.module.Category;
import dev.dragclient.core.module.Module;
import dev.dragclient.core.setting.NumberSetting;

/** Scales the item in your hand, like Lunar Client's item scaling (visual only). */
public final class ItemResize extends Module {
    public final NumberSetting scale = add(new NumberSetting("Scale", 1.25, 0.25, 3, 0.05).suffix("x")
            .describe("1x is the normal size. Below 1x makes the item smaller."));

    public ItemResize() {
        super("Item Resize", "Make the item in your hand bigger or smaller.", Category.VISUAL);
    }

    /** Scale for the held item (1 = vanilla). */
    public static float held() {
        DragClient c = DragClient.get();
        if (c == null) return 1f;
        ItemResize m = c.modules().get(ItemResize.class);
        return m != null && m.isEnabled() ? m.scale.f() : 1f;
    }
}
