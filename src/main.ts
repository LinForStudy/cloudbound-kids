import './style.css';
import { GameEngine } from './game/engine';

const app = document.getElementById('app');
if (!app) throw new Error('#app not found');

const engine = new GameEngine(app);

if (import.meta.hot) {
  import.meta.hot.dispose(() => engine.dispose());
}
