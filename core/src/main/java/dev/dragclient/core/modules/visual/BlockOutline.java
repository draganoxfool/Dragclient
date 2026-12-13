package dev.dragclient.core.modules.visual;

import dev.dragclient.core.module.Category;
import dev.dragclient.core.module.Module;
import dev.dragclient.core.setting.BoolSetting;
import dev.dragclient.core.setting.ColorSetting;
import dev.dragclient.core.setting.NumberSetting;

public final class BlockOutline extends Module {
    public final ColorSetting color = add(new ColorSetting("Outline Color", 0xCCFFFFFF));
    public final NumberSetting width = add(new NumberSetting("Line Width", 2, 1, 6, 0.5));
    public final BoolSetting fill = add(new BoolSetting("Fill", false));
    public final ColorSetting fillColor = add(new ColorSetting("Fill Color", 0x22FFFFFF).visibleWhen(fill::on));

    public BlockOutline() {
        super("Block Outline", "Customise the outline of the block you're looking at.", Category.VISUAL);
    }
}
