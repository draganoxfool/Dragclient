package dev.dragclient.v1_21_4;

/** Extra data stored on ItemEntityRenderState (implemented by a mixin). */
public interface ItemStateDuck {
    boolean cool$onGround();

    void cool$setOnGround(boolean onGround);

    String cool$itemId();

    void cool$setItemId(String id);
}
