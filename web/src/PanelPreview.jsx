import { useEffect, useRef, useState } from 'react';
import { Box, MoveVertical, RotateCcw, RotateCw } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Card } from './ui';

function tiltRotation(command) {
  // 56° was observed with the face skyward and 20° from horizontal.
  // Infer one physical degree per command degree; increasing command tips the face downward.
  return THREE.MathUtils.degToRad(command - 56 + 20 - 90);
}

function createTracker(scene) {
  const anodized = new THREE.MeshStandardMaterial({ color: 0x343d4b, metalness: 0.48, roughness: 0.4 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x9ba7b6, metalness: 0.57, roughness: 0.32 });
  const polymer = new THREE.MeshStandardMaterial({ color: 0x202832, roughness: 0.75 });
  const backsheet = new THREE.MeshStandardMaterial({ color: 0x556170, roughness: 0.59 });
  const substrate = new THREE.MeshStandardMaterial({ color: 0x101923, roughness: 0.65 });

  function part(parent, geometry, material, x, y, z) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function plate(parent, width, height, depth, material, x, y, z) {
    return part(parent, new THREE.BoxGeometry(width, height, depth), material, x, y, z);
  }

  function collar(parent, top, bottom, height, material, y, sides = 48) {
    return part(parent, new THREE.CylinderGeometry(top, bottom, height, sides), material, 0, y, 0);
  }

  collar(scene, 0.79, 0.85, 0.1, anodized, 0.05);
  collar(scene, 0.74, 0.79, 0.075, steel, 0.1375);
  collar(scene, 0.49, 0.55, 0.15, polymer, 0.24);
  const anchorBolt = new THREE.CylinderGeometry(0.048, 0.052, 0.033, 6);
  for (let index = 0; index < 6; index++) {
    const angle = index * Math.PI / 3;
    const bolt = part(scene, anchorBolt, steel, Math.cos(angle) * 0.65, 0.182, Math.sin(angle) * 0.65);
    bolt.rotation.y = angle;
  }

  const pan = new THREE.Group();
  scene.add(pan);
  collar(pan, 0.477, 0.477, 0.082, steel, 0.34);
  collar(pan, 0.413, 0.455, 0.14, anodized, 0.43);
  collar(pan, 0.22, 0.37, 0.94, anodized, 0.97, 8);
  collar(pan, 0.215, 0.25, 0.08, steel, 1.46, 8);
  plate(pan, 0.9, 0.14, 0.32, anodized, 0, 1.49, 0);
  for (const x of [-0.38, 0.38]) {
    plate(pan, 0.13, 0.3, 0.27, anodized, x, 1.61, 0);
    part(pan, new THREE.CylinderGeometry(0.143, 0.143, 0.12, 28), steel, x, 1.75, 0).rotation.z = Math.PI / 2;
  }
  plate(pan, 0.21, 0.24, 0.29, polymer, 0.53, 1.73, 0);
  part(pan, new THREE.CylinderGeometry(0.072, 0.072, 0.034, 24), steel, 0.65, 1.75, 0).rotation.z = Math.PI / 2;

  const tilt = new THREE.Group();
  tilt.position.y = 1.75;
  pan.add(tilt);
  part(tilt, new THREE.CylinderGeometry(0.082, 0.082, 1.05, 24), steel, 0, 0, 0).rotation.z = Math.PI / 2;
  plate(tilt, 1.28, 0.17, 0.12, anodized, 0, 0, 0.052);

  // Recess the cell laminate within an aluminum frame, with a separate service side.
  plate(tilt, 3.08, 1.9, 0.075, backsheet, 0, 0, 0.148);
  plate(tilt, 3.08, 1.9, 0.012, substrate, 0, 0, 0.19);
  for (const x of [-1.57, 1.57]) {
    plate(tilt, 0.058, 2.01, 0.119, steel, x, 0, 0.153);
  }
  for (const y of [-0.976, 0.976]) {
    plate(tilt, 3.08, 0.058, 0.119, steel, 0, y, 0.153);
  }
  for (const x of [-0.84, 0.84]) {
    plate(tilt, 0.075, 1.8, 0.065, anodized, x, 0, 0.093);
  }
  plate(tilt, 0.38, 0.24, 0.07, polymer, 0, 0.59, 0.08);

  // The bracket joins the center of the top rail to the four-quadrant LDR mount.
  const sensorMount = new THREE.Group();
  sensorMount.position.set(0, 1.225, 0.197);
  tilt.add(sensorMount);
  const sensorBoard = new THREE.MeshStandardMaterial({ color: 0x375546, roughness: 0.72 });
  const sensorFace = new THREE.MeshStandardMaterial({ color: 0xd5a669, roughness: 0.67 });
  plate(sensorMount, 0.19, 0.28, 0.05, steel, 0, -0.2, -0.063);
  plate(sensorMount, 0.44, 0.44, 0.038, anodized, 0, 0, -0.036);
  plate(sensorMount, 0.42, 0.42, 0.017, sensorBoard, 0, 0, -0.0085);

  // Solid walls project past the sensing faces so each quadrant can be shaded separately.
  plate(sensorMount, 0.42, 0.026, 0.092, polymer, 0, 0, 0.046);
  for (const y of [-0.1115, 0.1115]) {
    plate(sensorMount, 0.026, 0.197, 0.092, polymer, 0, y, 0.046);
  }

  const sensorRim = new THREE.CylinderGeometry(0.067, 0.067, 0.024, 24).rotateX(Math.PI / 2);
  const sensingDisc = new THREE.CylinderGeometry(0.055, 0.055, 0.009, 24).rotateX(Math.PI / 2);
  const sensorTrace = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-0.036, -0.025, 0),
    new THREE.Vector3(-0.023, -0.025, 0),
    new THREE.Vector3(-0.023, 0.025, 0),
    new THREE.Vector3(-0.008, 0.025, 0),
    new THREE.Vector3(-0.008, -0.025, 0),
    new THREE.Vector3(0.008, -0.025, 0),
    new THREE.Vector3(0.008, 0.025, 0),
    new THREE.Vector3(0.023, 0.025, 0),
    new THREE.Vector3(0.023, -0.025, 0),
    new THREE.Vector3(0.036, -0.025, 0),
  ]);
  const sensorTraceMaterial = new THREE.LineBasicMaterial({ color: 0x78432d });
  for (const x of [-0.111, 0.111]) {
    for (const y of [-0.111, 0.111]) {
      part(sensorMount, sensorRim, polymer, x, y, 0.012);
      part(sensorMount, sensingDisc, sensorFace, x, y, 0.027);
      const trace = new THREE.Line(sensorTrace, sensorTraceMaterial);
      trace.position.set(x, y, 0.032);
      sensorMount.add(trace);
    }
  }

  const halfWidth = 0.24;
  const halfHeight = 0.22;
  const clip = 0.035;
  const cellShape = new THREE.Shape();
  cellShape.moveTo(-halfWidth + clip, -halfHeight);
  cellShape.lineTo(halfWidth - clip, -halfHeight);
  cellShape.lineTo(halfWidth, -halfHeight + clip);
  cellShape.lineTo(halfWidth, halfHeight - clip);
  cellShape.lineTo(halfWidth - clip, halfHeight);
  cellShape.lineTo(-halfWidth + clip, halfHeight);
  cellShape.lineTo(-halfWidth, halfHeight - clip);
  cellShape.lineTo(-halfWidth, -halfHeight + clip);
  cellShape.closePath();

  const rows = 4;
  const columns = 6;
  const cells = new THREE.InstancedMesh(
    new THREE.ShapeGeometry(cellShape),
    new THREE.MeshPhysicalMaterial({ metalness: 0.27, roughness: 0.4, clearcoat: 0.4, clearcoatRoughness: 0.29 }),
    rows * columns
  );
  const tint = [0x1d3652, 0x233d5b, 0x203852, 0x263f59].map(color => new THREE.Color(color));
  const placement = new THREE.Matrix4();
  const traces = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const x = (column - (columns - 1) / 2) * 0.502;
      const y = (row - (rows - 1) / 2) * 0.463;
      const index = row * columns + column;
      cells.setMatrixAt(index, placement.makeTranslation(x, y, 0.197));
      cells.setColorAt(index, tint[(column + row * 3) % tint.length]);
      for (const busbar of [-0.12, 0, 0.12]) {
        traces.push(x + busbar, y - halfHeight, 0.198, x + busbar, y + halfHeight, 0.198);
      }
      for (const finger of [-0.135, -0.09, -0.045, 0, 0.045, 0.09, 0.135]) {
        traces.push(x - halfWidth, y + finger, 0.198, x + halfWidth, y + finger, 0.198);
      }
    }
  }
  tilt.add(cells);
  const traceGeometry = new THREE.BufferGeometry();
  traceGeometry.setAttribute('position', new THREE.Float32BufferAttribute(traces, 3));
  tilt.add(new THREE.LineSegments(traceGeometry, new THREE.LineBasicMaterial({
    color: 0x83a9c6, transparent: true, opacity: 0.22,
  })));

  return { pan, tilt };
}

function createFloor() {
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { gridColor: { value: new THREE.Color(0x637284) } },
    vertexShader: `
      varying vec2 point;
      void main() {
        point = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 gridColor;
      varying vec2 point;
      void main() {
        vec2 cell = point / 0.4;
        vec2 line = abs(fract(cell - 0.5) - 0.5) / max(fwidth(cell), vec2(0.001));
        float radius = length(point);
        float grid = 0.31 * (1.0 - min(min(line.x, line.y), 1.0)) * (1.0 - smoothstep(0.9, 3.9, radius));
        float shadow = 1.0 - smoothstep(0.54, 1.35, length(point - vec2(0.16, -0.12)));
        float litGrid = grid * (1.0 - shadow);
        float opacity = litGrid + shadow * 0.6;
        gl_FragColor = vec4(gridColor * litGrid / max(opacity, 0.001), opacity);
        #include <colorspace_fragment>
      }
    `,
  }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.012;
  return floor;
}

function createPreview(host, setUnavailable) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  const canvas = renderer.domElement;
  canvas.className = 'block size-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-foreground';
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', '3D panel view. Arrow keys orbit; plus and minus zoom.');
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-3, 3, 2, -2, 0.1, 30);
  camera.position.set(4.2, 5.09, 7.4);

  scene.add(new THREE.HemisphereLight(0xe2edff, 0x6a7080, 2.1));
  const key = new THREE.DirectionalLight(0xffeedc, 3);
  key.position.set(3, 7, 4);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xb6d4ff, 1.8);
  rim.position.set(-5, 3, -4);
  scene.add(rim, createFloor());
  const tracker = createTracker(scene);

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 1.45, 0);
  controls.enablePan = false;
  controls.cursorStyle = 'grab';
  controls.rotateSpeed = 0.65;
  controls.minPolarAngle = THREE.MathUtils.degToRad(20);
  controls.maxPolarAngle = THREE.MathUtils.degToRad(86);
  controls.minZoom = 0.75;
  controls.maxZoom = 1.65;
  controls.enabled = false;
  controls.update();
  controls.saveState();

  let frame = null;
  let hasSize = false;
  let hasPose = false;
  let contextLost = false;

  function draw() {
    if (!hasSize || !hasPose || contextLost || frame !== null) return;
    frame = window.requestAnimationFrame(() => {
      frame = null;
      if (hasPose && !contextLost) renderer.render(scene, camera);
    });
  }

  function onKeyDown(event) {
    if (!controls.enabled) return;
    const step = Math.PI / 20;
    switch (event.key) {
      case 'ArrowLeft': controls.rotateLeft(step); break;
      case 'ArrowRight': controls.rotateLeft(-step); break;
      case 'ArrowUp': controls.rotateUp(step); break;
      case 'ArrowDown': controls.rotateUp(-step); break;
      case '+':
      case '=': controls.dollyIn(0.9); break;
      case '-': controls.dollyOut(0.9); break;
      default: return;
    }
    event.preventDefault();
  }

  function onContextLost() {
    contextLost = true;
    controls.enabled = false;
    setUnavailable(true);
  }

  function onContextRestored() {
    contextLost = false;
    controls.enabled = hasPose;
    setUnavailable(false);
    draw();
  }

  controls.addEventListener('change', draw);
  canvas.addEventListener('keydown', onKeyDown);
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  const resize = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    if (!width || !height) {
      hasSize = false;
      return;
    }
    const aspect = width / height;
    const halfHeight = Math.max(1.94, 2.12 / aspect);
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    hasSize = true;
    draw();
  });
  resize.observe(host);
  host.append(canvas);

  return {
    pose(pan, tilt) {
      hasPose = Number.isFinite(pan) && Number.isFinite(tilt);
      controls.enabled = hasPose && !contextLost;
      if (!hasPose) return;
      tracker.pan.rotation.y = THREE.MathUtils.degToRad(pan - 90);
      tracker.tilt.rotation.x = tiltRotation(tilt);
      draw();
    },
    resetView() {
      controls.reset();
    },
    dispose() {
      resize.disconnect();
      if (frame !== null) window.cancelAnimationFrame(frame);
      controls.removeEventListener('change', draw);
      controls.dispose();
      canvas.removeEventListener('keydown', onKeyDown);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      const resources = new Set();
      scene.traverse(object => {
        if (object.geometry) resources.add(object.geometry);
        if (object.material) resources.add(object.material);
        if (object.isInstancedMesh) resources.add(object);
      });
      resources.forEach(resource => resource.dispose());
      renderer.dispose();
      canvas.remove();
    },
  };
}

export function PanelPreview({ pan, tilt, touchLayout = false, simulated = false }) {
  const host = useRef(null);
  const preview = useRef(null);
  const [unavailable, setUnavailable] = useState(false);
  const live = Number.isFinite(pan) && Number.isFinite(tilt);
  const normalY = live ? -Math.sin(tiltRotation(tilt)) : 0;
  const planeAngle = Math.round(THREE.MathUtils.radToDeg(Math.acos(Math.abs(normalY))));
  const orientation = planeAngle === 90 ? 'Upright' : normalY > 0 ? 'Faces sky' : 'Faces ground';
  const interactive = live && !unavailable;

  useEffect(() => {
    try {
      const view = createPreview(host.current, setUnavailable);
      preview.current = view;
      return () => {
        view.dispose();
        preview.current = null;
      };
    } catch {
      setUnavailable(true);
    }
  }, []);

  useEffect(() => {
    preview.current?.pose(pan, tilt);
  }, [pan, tilt]);

  return (
    <Card aria-labelledby="panel-preview-title" className="mt-3 overflow-hidden">
      <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.65fr)]">
        <div className="p-4 sm:p-6">
          <h2 id="panel-preview-title" className="flex items-center gap-2 text-sm font-semibold">
            <Box size={17} strokeWidth={1.75} aria-hidden="true" /> Panel orientation
          </h2>
          <p className="mt-2 text-xs text-muted-foreground">{simulated ? 'Simulated servo commands.' : 'Commanded angles from the Uno.'}</p>
          <dl className={`mt-4 grid grid-cols-2 gap-4 ${touchLayout ? 'hidden md:grid' : ''}`}>
            <div><dt className="flex items-center gap-2 text-xs text-muted-foreground"><RotateCw size={14} aria-hidden="true" /> Pan</dt>
              <dd className="mt-1 text-2xl font-semibold">{live ? `${pan}°` : '—'}</dd></div>
            <div><dt className="flex items-center gap-2 text-xs text-muted-foreground"><MoveVertical size={14} aria-hidden="true" /> Tilt</dt>
              <dd className="mt-1 text-2xl font-semibold">{live ? `${tilt}°` : '—'}</dd></div>
            <div className="col-span-2 border-t border-border pt-3">
              <dt className="text-xs text-muted-foreground">Estimated physical tilt</dt>
              <dd className="mt-1 text-sm">
                {live ? <><span className="font-medium">≈{planeAngle}° from horizontal</span><span className="text-muted-foreground"> · {orientation}</span></> : '—'}
              </dd>
            </div>
          </dl>
        </div>
        <div className="flex min-w-0 flex-col border-t border-border bg-background md:border-t-0 md:border-l">
          <div className="relative h-52 bg-[radial-gradient(ellipse_at_center,#1a1e26_0%,var(--color-background)_76%)] sm:h-64">
            <div ref={host} className={`absolute inset-0 ${interactive ? '' : 'invisible'}`} />
            {!interactive && <p className="absolute inset-0 grid place-items-center px-4 text-center text-sm text-muted-foreground">
              {unavailable ? '3D preview unavailable in this browser' : 'Waiting for Uno angles'}
            </p>}
          </div>
          <div className="flex min-h-11 items-center justify-between gap-3 border-t border-border px-3 py-1">
            {interactive && <>
              <p className="text-xs text-muted-foreground">{touchLayout ? 'Drag to orbit · Pinch to zoom' : 'Drag to orbit · Scroll or pinch to zoom'}</p>
              <button
                type="button"
                onClick={() => preview.current?.resetView()}
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
              >
                <RotateCcw size={13} aria-hidden="true" /> Reset view
              </button>
            </>}
          </div>
          {touchLayout && live && <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground md:hidden">
            Estimated tilt: ≈{planeAngle}° from horizontal · {orientation}
          </p>}
        </div>
      </div>
    </Card>
  );
}
