package dev.dragclient.core.api;

import java.util.List;
import java.util.UUID;

/** Read-only (mostly) view of the running game, implemented per Minecraft version. */
public interface GameState {
    boolean inWorld();

    int fps();

    /** Own latency in ms, or -1 if unknown. */
    int ping();

    /** Address of the connected server, or null in singleplayer / menus. */
    String serverAddress();

    String selfName();

    UUID selfUuid();

    double x();

    double y();

    double z();

    float yaw();

    float pitch();

    String biome();

    /** "overworld", "the_nether", "the_end" or a modded id. */
    String dimension();

    /** World time of day in ticks (not wrapped). */
    long worldTime();

    float health();

    float maxHealth();

    int food();

    float saturation();

    /** Armor piece by slot: 0 = boots, 1 = leggings, 2 = chestplate, 3 = helmet. */
    ItemRef armor(int slot);

    ItemRef mainHand();

    /** Offhand item, or {@link ItemRef#EMPTY} on versions without an offhand. */
    ItemRef offHand();

    /** Total count of items with any of the given ids in the inventory (incl. offhand). */
    int countItems(String... ids);

    /** A single item of the given id (for drawing icons), or EMPTY if unknown on this version. */
    ItemRef itemOf(String id);

    List<EffectInfo> effects();

    /** Lines of the sidebar scoreboard, top to bottom. Empty when there is no sidebar. */
    default List<String> sidebarLines() { return java.util.Collections.emptyList(); }

    /** Players shown in the tab list, or -1 when there is no connection / the value is unknown. */
    default int playerCount() { return -1; }

    /** Player limit reported by the server, or -1 when unknown. */
    default int maxPlayers() { return -1; }

    /** Name of the highest-priority enabled resource pack (excluding the default one). */
    String resourcePack();

    /** Remaining cooldown fraction (0..1) for an item id; 0 on versions without cooldowns. */
    float cooldown(String itemId);

    boolean sprinting();

    boolean sneaking();

    boolean thirdPerson();

    /** True when the F1 "hide HUD" toggle is active. */
    boolean hudHidden();

    /** Sets the F1 "hide HUD" toggle (used for clean screenshots). */
    default void setHudHidden(boolean hidden) {}

    /** True when the F3 debug screen is visible. */
    boolean debugOpen();

    /**
     * Code bound to a vanilla key mapping, as a GLFW key or {@code Keys.mouse(button)}.
     * Names: forward, left, back, right, jump, sprint, sneak, attack, use.
     */
    int bindingKey(String name);

    /** 0 = first person, 1 = third person back, 2 = third person front. */
    int perspective();

    void setPerspective(int perspective);

    /** Force the vanilla sprint/sneak key binding held (for toggle sprint/sneak). */
    void setSprintHeld(boolean held);

    void setSneakHeld(boolean held);

    /** Force the use and attack bindings held. Only the promo-footage self-test needs these (1.8.9 block hitting). */
    default void setUseHeld(boolean held) {}

    default void setAttackHeld(boolean held) {}

    /** UUIDs of players currently loaded in the world (for cosmetics lookups). */
    List<UUID> loadedPlayers();

    // ---------------------------------------------------------------- extra info for the newer modules

    /** Absorption (golden hearts), in health points. */
    default float absorption() { return 0f; }

    /** Attack cooldown charge, 0..1 (always 1 on versions without attack cooldowns). */
    default float attackCharge() { return 1f; }

    /** True while gliding with an elytra. */
    default boolean gliding() { return false; }

    /** True while riding something (horse, boat, minecart ...). */
    default boolean riding() { return false; }

    /**
     * Stats of the horse-like mount being ridden: {speed in blocks/s, jump height in blocks, health,
     * max health}, or null when not riding one.
     */
    default double[] mountStats() { return null; }

    /** A living entity by id, or null if it isn't loaded (or isn't living). */
    default LivingInfo living(int entityId) { return null; }

    /** The block under the crosshair (within reach), or null. */
    default BlockInfo targetBlock() { return null; }

    /** Bounding box {minX, minY, minZ, maxX, maxY, maxZ} of the entity under the crosshair, or null. */
    default double[] targetEntityBox(float partialTicks) { return null; }

    /** Every non-empty stack in the main inventory and offhand (not armor). */
    default List<ItemRef> inventory() { return java.util.Collections.emptyList(); }

    /** Primed TNT that's loaded. */
    default List<WorldEntity> primedTnt(float partialTicks) { return java.util.Collections.emptyList(); }

    /** Dropped items within {@code range} blocks of the player. */
    default List<WorldEntity> droppedItems(float partialTicks, double range) { return java.util.Collections.emptyList(); }

    /**
     * Spots around the player where a mob could stand: a solid floor with two blocks of room above,
     * within {@code radius} horizontally and {@code height} vertically. Packed as five ints per spot:
     * x, y (the air block above the floor), z, block light, sky light.
     */
    default int[] spawnSpots(int radius, int height) { return new int[0]; }
}
