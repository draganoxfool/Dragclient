package dev.dragclient.core.tools;

import dev.dragclient.core.api.ModelRenderer;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Records cosmetic geometry in model space instead of drawing it.
 *
 * <p>Transforms use the same column-major, post-multiplied math as the platform renderer, so
 * every recorded vertex is already in the cosmetic's final model space. UVs and normals are
 * ignored; colours are stored as passed ({@code 0xAARRGGBB}) and the emissive flag is kept per
 * quad.
 */
public final class RecordingModelRenderer implements ModelRenderer {
    public static final class Vertex {
        public final float x, y, z;
        public final int argb;

        Vertex(float x, float y, float z, int argb) {
            this.x = x;
            this.y = y;
            this.z = z;
            this.argb = argb;
        }
    }

    public static final class Quad {
        public final boolean emissive;
        public final Vertex[] vertices;

        Quad(boolean emissive, Vertex[] vertices) {
            this.emissive = emissive;
            this.vertices = vertices;
        }
    }

    private final List<Quad> quads = new ArrayList<Quad>();
    private final ArrayDeque<float[]> stack = new ArrayDeque<float[]>();
    private final List<Vertex> pending = new ArrayList<Vertex>(4);
    /** Column-major 4x4, like OpenGL. */
    private float[] m = identity();
    private boolean emissive;
    private boolean drawing;

    /** Recorded quads in draw order. */
    public List<Quad> quads() {
        return Collections.unmodifiableList(quads);
    }

    public int quadCount() {
        return quads.size();
    }

    /** Clears recorded quads and returns the transform stack to its initial state. */
    public void clear() {
        quads.clear();
        pending.clear();
        stack.clear();
        m = identity();
        emissive = false;
        drawing = false;
    }

    @Override
    public void push() {
        stack.push(m.clone());
    }

    @Override
    public void pop() {
        m = stack.isEmpty() ? identity() : stack.pop();
    }

    @Override
    public void translate(float x, float y, float z) {
        m[12] += m[0] * x + m[4] * y + m[8] * z;
        m[13] += m[1] * x + m[5] * y + m[9] * z;
        m[14] += m[2] * x + m[6] * y + m[10] * z;
    }

    @Override
    public void rotate(float degrees, float x, float y, float z) {
        float len = (float) Math.sqrt(x * x + y * y + z * z);
        if (len == 0) return;
        x /= len;
        y /= len;
        z /= len;
        double rad = Math.toRadians(degrees);
        float c = (float) Math.cos(rad), s = (float) Math.sin(rad), t = 1 - c;
        float[] r = {
                t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0,
                t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0,
                t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0,
                0, 0, 0, 1};
        float[] o = new float[16];
        for (int col = 0; col < 4; col++) {
            for (int row = 0; row < 4; row++) {
                o[col * 4 + row] = m[row] * r[col * 4] + m[4 + row] * r[col * 4 + 1]
                        + m[8 + row] * r[col * 4 + 2] + m[12 + row] * r[col * 4 + 3];
            }
        }
        m = o;
    }

    @Override
    public void scale(float x, float y, float z) {
        for (int i = 0; i < 3; i++) {
            m[i] *= x;
            m[4 + i] *= y;
            m[8 + i] *= z;
        }
    }

    @Override
    public void begin(int texture, boolean emissive) {
        if (drawing) throw new IllegalStateException("begin() while a batch is already open");
        this.emissive = emissive;
        pending.clear();
        drawing = true;
    }

    @Override
    public void vertex(float x, float y, float z, float u, float v, int argb, float nx, float ny, float nz) {
        if (!drawing) throw new IllegalStateException("vertex() without begin()");
        float px = m[0] * x + m[4] * y + m[8] * z + m[12];
        float py = m[1] * x + m[5] * y + m[9] * z + m[13];
        float pz = m[2] * x + m[6] * y + m[10] * z + m[14];
        pending.add(new Vertex(px, py, pz, argb));
        if (pending.size() == 4) {
            quads.add(new Quad(emissive, pending.toArray(new Vertex[4])));
            pending.clear();
        }
    }

    @Override
    public void end() {
        if (!drawing) return;
        if (!pending.isEmpty()) {
            throw new IllegalStateException("end() with " + pending.size() + " leftover vertex/vertices");
        }
        drawing = false;
    }

    private static float[] identity() {
        return new float[]{1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1};
    }
}
