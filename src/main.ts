import './style.css';
import { createGallery } from './render/gallery';
import { createCityScene } from './render/scene';

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#city');
  const status = document.querySelector<HTMLElement>('#status');
  if (!canvas || !status) {
    throw new Error('Missing #city canvas or #status element in index.html');
  }

  // `?gallery` shows every building kit module for review instead of the city.
  const showGallery = new URLSearchParams(window.location.search).has('gallery');

  try {
    const { deviceType } = showGallery ? await createGallery(canvas) : await createCityScene(canvas);
    status.textContent = showGallery ? `Gallery · ${deviceType}` : deviceType;
  } catch (error) {
    console.error(error);
    status.textContent = 'Nocity needs a browser with WebGPU or WebGL 2.';
  }
}

void main();
