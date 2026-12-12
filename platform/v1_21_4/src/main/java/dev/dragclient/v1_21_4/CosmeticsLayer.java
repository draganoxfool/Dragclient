package dev.dragclient.v1_21_4;

import com.mojang.blaze3d.vertex.PoseStack;
import dev.dragclient.core.DragClient;
import dev.dragclient.core.cosmetic.CosmeticContext;
import dev.dragclient.core.cosmetic.Loadout;
import net.minecraft.client.Minecraft;
import net.minecraft.client.model.PlayerModel;
import net.minecraft.client.renderer.MultiBufferSource;
import net.minecraft.client.renderer.entity.RenderLayerParent;
import net.minecraft.client.renderer.entity.layers.RenderLayer;
import net.minecraft.client.renderer.entity.state.PlayerRenderState;

import java.util.UUID;

/** Renders mesh cosmetics (wings, hats, halos, auras) on players. */
public final class CosmeticsLayer extends RenderLayer<PlayerRenderState, PlayerModel> {
    private final ModelRenderer21 mr = new ModelRenderer21();
    private final CosmeticContext ctx = new CosmeticContext();

    public CosmeticsLayer(RenderLayerParent<PlayerRenderState, PlayerModel> parent) {
        super(parent);
    }

    @Override
    public void render(PoseStack pose, MultiBufferSource buffers, int light, PlayerRenderState state, float yRot, float xRot) {
        if (state.isInvisible || DragClient.get() == null) return;
        CoolPlayerState duck = (CoolPlayerState) state;
        UUID id = duck.cool$uuid();
        if (id == null) return;
        Loadout l = DragClient.get().cosmetics().loadoutOf(id);
        if (l == null || l.isEmpty()) return;
        ctx.uuid = id;
        ctx.self = Minecraft.getInstance().player != null && id.equals(Minecraft.getInstance().player.getUUID());
        ctx.age = state.ageInTicks;
        ctx.limbSwing = state.walkAnimationPos;
        ctx.limbSwingAmount = state.walkAnimationSpeed;
        ctx.sneaking = state.isCrouching;
        ctx.flying = state.isFallFlying || duck.cool$flying();
        ctx.wearingHelmet = !state.headEquipment.isEmpty();
        ctx.wearingChestplate = !state.chestEquipment.isEmpty();
        ctx.white = Platform21.TEXTURES.white();

        PlayerModel model = getParentModel();
        mr.setup(pose, buffers, light);
        pose.pushPose();
        model.body.translateAndRotate(pose);
        DragClient.get().cosmetics().renderBody(id, mr, ctx);
        pose.popPose();

        pose.pushPose();
        model.head.translateAndRotate(pose);
        DragClient.get().cosmetics().renderHead(id, mr, ctx);
        pose.popPose();
    }
}
