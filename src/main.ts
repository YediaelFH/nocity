import './style.css';
import { createBenchPage } from './render/bench/benchPage';
import { createGallery } from './render/gallery';
import { createSpike } from './render/spike';

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#city');
  const status = document.querySelector<HTMLElement>('#status');
  if (!canvas || !status) {
    throw new Error('Missing #city canvas or #status element in index.html');
  }

  // `?gallery` shows every building kit module for review instead of the city.
  // `?bench` shows a Benchmark_City for the Benchmark_Tool, without any overlay.
  // Until the city renderer (Task 5) exists, the default page is the visual spike block.
  const params = new URLSearchParams(window.location.search);
  const showGallery = params.has('gallery');
  const showBench = !showGallery && params.has('bench');

  try {
    if (showBench) {
      await createBenchPage(canvas);
      return;
    }
    const { deviceType } = showGallery ? await createGallery(canvas) : await createSpike(canvas);
    status.textContent = showGallery ? `Gallery · ${deviceType}` : deviceType;
  } catch (error) {
    console.error(error);
    status.textContent = 'Nocity needs a browser with WebGPU or WebGL 2.';
  }
}

void main();
