package org.karatala.shravanam.player;

import android.annotation.SuppressLint;
import android.view.GestureDetector;
import android.view.MotionEvent;
import android.view.View;
import java.util.function.Consumer;

/** The gestures of src/cover-taps.ts on the video screen: a hold plays faster until the release, and a double tap at a side jumps back or forward. */
final class VideoGestures extends GestureDetector.SimpleOnGestureListener implements View.OnTouchListener {
    private final View area;
    private final GestureDetector detector;
    private final Consumer<Boolean> hold;
    /** True: forward. */
    private final Consumer<Boolean> jump;
    private boolean holding;

    VideoGestures(View area, Consumer<Boolean> hold, Consumer<Boolean> jump) {
        this.area = area;
        this.hold = hold;
        this.jump = jump;
        this.detector = new GestureDetector(area.getContext(), this);
        area.setOnTouchListener(this);
    }

    @SuppressLint("ClickableViewAccessibility") // The buttons under the video do the same jumps.
    @Override public boolean onTouch(View view, MotionEvent event) {
        this.detector.onTouchEvent(event);
        int action = event.getActionMasked();
        if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL || action == MotionEvent.ACTION_POINTER_DOWN) this.release();
        return true;
    }

    void release() {
        if (!this.holding) return;
        this.holding = false;
        this.hold.accept(false);
    }

    @Override public boolean onDown(MotionEvent event) { return true; }
    @Override public void onLongPress(MotionEvent event) { this.holding = true; this.hold.accept(true); }
    @Override public boolean onDoubleTap(MotionEvent event) {
        float share = this.area.getWidth() > 0 ? event.getX() / this.area.getWidth() : 0.5f;
        if (share < 0.4f || share > 0.6f) this.jump.accept(share > 0.5f);
        return true;
    }
}
