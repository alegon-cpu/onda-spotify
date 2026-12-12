package app.onda.mobile;

import android.content.Context;
import android.util.AttributeSet;
import android.view.View;
import com.getcapacitor.CapacitorWebView;

/**
 * WebView de Onda. Cuando la app pasa a segundo plano o se bloquea la pantalla, Android le dice
 * a la WebView que su ventana ya no se ve y Chromium para el vídeo de YouTube. Mientras haya una
 * canción puesta (MediaService activo) se le sigue diciendo que se ve, para que la música siga.
 */
public class OndaWebView extends CapacitorWebView {

    public OndaWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
    }

    @Override
    protected void onWindowVisibilityChanged(int visibility) {
        if (visibility != View.VISIBLE && MediaService.isActive()) {
            super.onWindowVisibilityChanged(View.VISIBLE);
            return;
        }
        super.onWindowVisibilityChanged(visibility);
    }
}
