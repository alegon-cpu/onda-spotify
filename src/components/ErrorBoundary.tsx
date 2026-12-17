import { Component, type ReactNode } from 'react';
import { reportError } from '../lib/report';

/**
 * Si una pantalla falla al dibujarse, en vez de quedarse todo en blanco se ve un aviso con
 * «Reintentar». Alrededor de cada pantalla: la barra de abajo y la música siguen funcionando.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; whole?: boolean }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('Onda:', error);
    reportError(error, this.props.whole ? 'app' : 'pantalla');
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className={`crash ${this.props.whole ? 'crash-whole' : ''}`} role="alert">
        <h2>{this.props.whole ? 'Onda ha tenido un problema' : 'Esta pantalla ha fallado'}</h2>
        <p className="muted">{this.props.whole ? 'Recarga para seguir. Tu música y tus listas están a salvo.' : 'La música sigue sonando. Prueba otra vez o vuelve atrás.'}</p>
        <div className="btn-row">
          {!this.props.whole && (
            <button className="btn btn-primary" onClick={() => this.setState({ error: null })}>
              Reintentar
            </button>
          )}
          <button className={`btn ${this.props.whole ? 'btn-primary' : 'btn-outline'}`} onClick={() => location.reload()}>
            Recargar Onda
          </button>
        </div>
        <details className="muted small">
          <summary>Detalles</summary>
          <code>{error.message}</code>
        </details>
      </div>
    );
  }
}
