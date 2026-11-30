import './style.css';
import { createCityScene } from './render/scene';

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#city');
  const status = document.querySelector<HTMLElement>('#status');
  if (!canvas || !status) {
    throw new Error('Missing #city canvas or #status element in index.html');
  }

  try {
    const { deviceType } = await createCityScene(canvas);
    status.textContent = deviceType;
  } catch (error) {
    console.error(error);
    status.textContent = 'Nocity needs a browser with WebGPU or WebGL 2.';
  }
}

void main();
