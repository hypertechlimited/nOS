import React, { useEffect, useRef, useState } from 'react';
import { Camera, Code2, Sparkles } from 'lucide-react';
import { vfsWriteBuffer } from '../lib/vfs';
import type { AppRuntimeProps } from '../types/os';

type ForceMode = 'vortex' | 'gravity' | 'orbit' | 'repel';

const WGSL_PRESETS: Record<string, string> = {
  'Aurora Field': `@fragment
fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let wave = sin(uv.x * 6.0 + u.time * 1.1) * 0.18 + cos(uv.x * 3.0 - u.time * 0.7) * 0.1;
  let d = abs(uv.y - (0.5 + wave));
  let glow = exp(-d * 7.5);
  let col = mix(vec3f(0.05, 0.1, 0.2), vec3f(0.28, 0.78, 1.0), glow) + vec3f(0.35, 0.2, 0.75) * exp(-d * 3.2) * 0.45;
  return vec4f(col, 1.0);
}`,
  'Plasma Rings': `@fragment
fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = uv * 2.0 - 1.0;
  let r = length(p);
  let v = sin(r * 14.0 - u.time * 2.4) * 0.5 + 0.5;
  let col = vec3f(0.2 + 0.7 * v, 0.35 + 0.45 * (1.0 - r), 0.75 + 0.25 * sin(u.time));
  return vec4f(col * (1.0 - r * 0.45), 1.0);
}`,
  'Cobalt Horizon': `@fragment
fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let sky = mix(vec3f(0.02, 0.05, 0.14), vec3f(0.18, 0.44, 0.92), pow(1.0 - uv.y, 1.8));
  let sun = exp(-length(uv - vec2f(0.5, 0.42)) * 5.0);
  return vec4f(sky + vec3f(0.75, 0.85, 1.0) * sun * 0.65, 1.0);
}`,
  'Thermal Prism': `@fragment
fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let a = sin(uv.x * 8.0 + u.time) * cos(uv.y * 8.0 - u.time * 0.8);
  let col = 0.5 + 0.5 * cos(u.time + uv.xyx * 3.0 + vec3f(0.0, 2.0, 4.0) + a);
  return vec4f(col * 0.85, 1.0);
}`,
};

const PARTICLE_WGSL = (forceId: number) => `
struct Params {
  time: f32,
  dt: f32,
  pointerX: f32,
  pointerY: f32,
  aspect: f32,
  mode: f32,
  pad1: f32,
  pad2: f32,
};

struct Particle {
  pos: vec2f,
  vel: vec2f,
};

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> particles: array<Particle>;

@compute @workgroup_size(64)
fn cs_main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&particles)) { return; }
  var p = particles[i];
  let center = vec2f(params.pointerX, params.pointerY);
  let diff = center - p.pos;
  let dist = max(length(diff), 0.04);
  let dir = diff / dist;
  var acc = vec2f(0.0, 0.0);
  if (${forceId} == 0) {
    // Vortex
    acc = dir * (0.35 / dist) + vec2f(-dir.y, dir.x) * 1.15;
  } else if (${forceId} == 1) {
    // Gravity
    acc = dir * (0.55 / (dist * dist + 0.08));
  } else if (${forceId} == 2) {
    // Orbit
    acc = dir * (dist - 0.45) * 1.8 + vec2f(-dir.y, dir.x) * 0.9;
  } else {
    // Repel
    acc = -dir * (0.28 / (dist * dist + 0.05)) - p.pos * 0.4;
  }
  p.vel = (p.vel + acc * params.dt) * 0.985;
  p.pos = p.pos + p.vel * params.dt;
  if (abs(p.pos.x) > 1.2 || abs(p.pos.y) > 1.2) {
    p.pos = p.pos * 0.25;
    p.vel = vec2f(0.0, 0.0);
  }
  particles[i] = p;
}

struct VsOut {
  @builtin(position) pos: vec4f,
  @location(0) quadUv: vec2f,
  @location(1) speed: f32,
};

@vertex
fn vs_main(@builtin(vertex_index) vid: u32, @builtin(instance_index) iid: u32) -> VsOut {
  let corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0)
  );
  let p = particles[iid];
  let q = corners[vid];
  let spd = clamp(length(p.vel), 0.0, 1.5);
  let size = 0.0085 + spd * 0.007;
  var out: VsOut;
  out.pos = vec4f(p.pos.x + (q.x * size) / max(params.aspect, 0.5), p.pos.y + q.y * size, 0.0, 1.0);
  out.quadUv = q;
  out.speed = spd;
  return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4f {
  let r = length(in.quadUv);
  if (r > 1.0) { discard; }
  let alpha = smoothstep(1.0, 0.15, r) * 0.72;
  let col = mix(vec3f(0.32, 0.62, 1.0), vec3f(0.76, 0.48, 1.0), in.speed * 0.75);
  return vec4f(col * alpha, alpha);
}
`;

export const GPULabApp: React.FC<AppRuntimeProps> = ({ notify, playSound }) => {
  const [tab, setTab] = useState<'particles' | 'shader'>('particles');
  const [forceMode, setForceMode] = useState<ForceMode>('vortex');
  const [particleCount, setParticleCount] = useState(16384);
  const [backend, setBackend] = useState<'Checking' | 'WebGPU (Instanced)' | 'Canvas 2D Fallback'>('Checking');
  const [fps, setFps] = useState(0);
  const [wgslCode, setWgslCode] = useState(WGSL_PRESETS['Aurora Field']);
  const [diagnostics, setDiagnostics] = useState<string>('Ready — edit WGSL and click Compile.');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;
    let rafId = 0;

    const forceIdx = ['vortex', 'gravity', 'orbit', 'repel'].indexOf(forceMode);

    const runCanvas2D = () => {
      setBackend('Canvas 2D Fallback');
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const count = Math.min(particleCount, 1200);
      const px = new Float32Array(count);
      const py = new Float32Array(count);
      const vx = new Float32Array(count);
      const vy = new Float32Array(count);
      for (let i = 0; i < count; i += 1) {
        const a = Math.random() * Math.PI * 2;
        const r = 0.15 + Math.random() * 0.75;
        px[i] = Math.cos(a) * r;
        py[i] = Math.sin(a) * r;
      }

      let last = performance.now();
      let frames = 0;
      let fpsTimer = last;

      const tick = (now: number) => {
        if (disposed) return;
        const dt = Math.min(0.033, (now - last) / 1000);
        last = now;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = canvas.clientWidth || 600;
        const h = canvas.clientHeight || 400;
        if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
          canvas.width = w * dpr;
          canvas.height = h * dpr;
        }
        ctx.fillStyle = 'rgba(7, 11, 20, 0.22)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const cx = pointerRef.current.x;
        const cy = pointerRef.current.y;

        for (let i = 0; i < count; i += 1) {
          const dx = cx - px[i];
          const dy = cy - py[i];
          const dist = Math.max(Math.hypot(dx, dy), 0.05);
          const nx = dx / dist;
          const ny = dy / dist;
          if (forceMode === 'vortex') {
            vx[i] += (nx * (0.35 / dist) - ny * 1.1) * dt;
            vy[i] += (ny * (0.35 / dist) + nx * 1.1) * dt;
          } else if (forceMode === 'gravity') {
            vx[i] += nx * (0.55 / (dist * dist + 0.08)) * dt;
            vy[i] += ny * (0.55 / (dist * dist + 0.08)) * dt;
          } else if (forceMode === 'orbit') {
            vx[i] += (nx * (dist - 0.45) * 1.8 - ny * 0.9) * dt;
            vy[i] += (ny * (dist - 0.45) * 1.8 + nx * 0.9) * dt;
          } else {
            vx[i] += (-nx * (0.28 / (dist * dist + 0.05)) - px[i] * 0.4) * dt;
            vy[i] += (-ny * (0.28 / (dist * dist + 0.05)) - py[i] * 0.4) * dt;
          }
          vx[i] *= 0.985;
          vy[i] *= 0.985;
          px[i] += vx[i] * dt;
          py[i] += vy[i] * dt;
          if (Math.abs(px[i]) > 1.2 || Math.abs(py[i]) > 1.2) {
            px[i] *= 0.25;
            py[i] *= 0.25;
            vx[i] = 0;
            vy[i] = 0;
          }
          const sx = (px[i] * 0.5 + 0.5) * canvas.width;
          const sy = (0.5 - py[i] * 0.5) * canvas.height;
          const spd = Math.min(1, Math.hypot(vx[i], vy[i]));
          ctx.fillStyle = `rgba(${Math.round(90 + spd * 110)}, ${Math.round(165 - spd * 40)}, 255, 0.78)`;
          ctx.beginPath();
          ctx.arc(sx, sy, 2.2 * dpr, 0, Math.PI * 2);
          ctx.fill();
        }
        frames += 1;
        if (now - fpsTimer >= 500) {
          setFps(Math.round((frames * 1000) / (now - fpsTimer)));
          frames = 0;
          fpsTimer = now;
        }
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    };

    const runWebGPU = async () => {
      const gpu = (navigator as any).gpu;
      if (!gpu) return runCanvas2D();
      try {
        const adapter = await gpu.requestAdapter();
        if (!adapter || disposed) return runCanvas2D();
        const device = await adapter.requestDevice();
        const ctx = canvas.getContext('webgpu') as any;
        if (!ctx || disposed) return runCanvas2D();

        const format = gpu.getPreferredCanvasFormat();
        ctx.configure({ device, format, alphaMode: 'opaque' });
        setBackend('WebGPU (Instanced)');

        const initData = new Float32Array(particleCount * 4);
        for (let i = 0; i < particleCount; i += 1) {
          const a = Math.random() * Math.PI * 2;
          const r = 0.1 + Math.random() * 0.8;
          initData[i * 4 + 0] = Math.cos(a) * r;
          initData[i * 4 + 1] = Math.sin(a) * r;
          initData[i * 4 + 2] = -Math.sin(a) * 0.25;
          initData[i * 4 + 3] = Math.cos(a) * 0.25;
        }

        const particleBuffer = device.createBuffer({
          size: initData.byteLength,
          usage: 0x0080 | 0x0008, // STORAGE | COPY_DST
        });
        device.queue.writeBuffer(particleBuffer, 0, initData);

        const paramBuffer = device.createBuffer({
          size: 32,
          usage: 0x0040 | 0x0008, // UNIFORM | COPY_DST
        });

        const module = device.createShaderModule({ code: PARTICLE_WGSL(forceIdx) });
        const computePipeline = device.createComputePipeline({
          layout: 'auto',
          compute: { module, entryPoint: 'cs_main' },
        });
        const renderPipeline = device.createRenderPipeline({
          layout: 'auto',
          vertex: { module, entryPoint: 'vs_main' },
          fragment: {
            module,
            entryPoint: 'fs_main',
            targets: [
              {
                format,
                blend: {
                  color: { srcFactor: 'src-alpha', dstFactor: 'one', operation: 'add' },
                  alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
                },
              },
            ],
          },
          primitive: { topology: 'triangle-list' },
        });

        const computeBG = device.createBindGroup({
          layout: computePipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: paramBuffer } },
            { binding: 1, resource: { buffer: particleBuffer } },
          ],
        });
        const renderBG = device.createBindGroup({
          layout: renderPipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: paramBuffer } },
            { binding: 1, resource: { buffer: particleBuffer } },
          ],
        });

        let last = performance.now();
        let frames = 0;
        let fpsTimer = last;

        const frame = (now: number) => {
          if (disposed) return;
          const dt = Math.min(0.033, (now - last) / 1000);
          last = now;
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const w = Math.max(1, Math.floor((canvas.clientWidth || 600) * dpr));
          const h = Math.max(1, Math.floor((canvas.clientHeight || 400) * dpr));
          if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
          }

          device.queue.writeBuffer(
            paramBuffer,
            0,
            new Float32Array([now / 1000, dt, pointerRef.current.x, pointerRef.current.y, w / h, forceIdx, 0, 0])
          );

          const encoder = device.createCommandEncoder();
          const cPass = encoder.beginComputePass();
          cPass.setPipeline(computePipeline);
          cPass.setBindGroup(0, computeBG);
          cPass.dispatchWorkgroups(Math.ceil(particleCount / 64));
          cPass.end();

          const rPass = encoder.beginRenderPass({
            colorAttachments: [
              {
                view: ctx.getCurrentTexture().createView(),
                clearValue: { r: 0.028, g: 0.043, b: 0.078, a: 1 },
                loadOp: 'clear',
                storeOp: 'store',
              },
            ],
          });
          rPass.setPipeline(renderPipeline);
          rPass.setBindGroup(0, renderBG);
          rPass.draw(6, particleCount); // instanced soft-circle quads
          rPass.end();
          device.queue.submit([encoder.finish()]);

          frames += 1;
          if (now - fpsTimer >= 500) {
            setFps(Math.round((frames * 1000) / (now - fpsTimer)));
            frames = 0;
            fpsTimer = now;
          }
          rafId = requestAnimationFrame(frame);
        };
        rafId = requestAnimationFrame(frame);
      } catch {
        runCanvas2D();
      }
    };

    if (tab === 'particles') {
      runWebGPU();
    }

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [tab, forceMode, particleCount]);

  const compileWgslCheck = async () => {
    const gpu = (navigator as any).gpu;
    if (!gpu) {
      setDiagnostics('Syntax check skipped — WebGPU unavailable in this browser.');
      return;
    }
    try {
      const adapter = await gpu.requestAdapter();
      const device = await adapter.requestDevice();
      const header = `struct Uniforms { time: f32, pad: f32 }; @group(0) @binding(0) var<uniform> u: Uniforms;\n`;
      const mod = device.createShaderModule({ code: header + wgslCode });
      const info = await mod.getCompilationInfo();
      if (!info.messages.length) {
        setDiagnostics('WGSL compiled cleanly with zero errors or warnings.');
      } else {
        setDiagnostics(
          info.messages.map((m: any) => `${m.type.toUpperCase()} L${m.lineNum}:${m.linePos} — ${m.message}`).join('\n')
        );
      }
    } catch (err) {
      setDiagnostics(err instanceof Error ? err.message : 'Compile check failed.');
    }
  };

  const capturePng = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob(async (blob) => {
      if (!blob) return;
      try {
        const buf = await blob.arrayBuffer();
        const name = `gpu-lab-${Date.now()}.png`;
        await vfsWriteBuffer(`home:/Pictures/${name}`, buf);
        playSound('sync');
        notify(`Saved capture to home:/Pictures/${name}`, 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Capture failed.', 'error');
      }
    }, 'image/png');
  };

  return (
    <div className="flex h-full w-full flex-col bg-[#070b14] text-[#eef3fb]">
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 bg-white/[0.03] px-3 py-2 text-xs">
        <button type="button" onClick={() => setTab('particles')} className={`nos-btn py-1 ${tab === 'particles' ? 'nos-btn-primary' : ''}`}>
          <Sparkles className="h-3.5 w-3.5" /> Compute Particles
        </button>
        <button type="button" onClick={() => setTab('shader')} className={`nos-btn py-1 ${tab === 'shader' ? 'nos-btn-primary' : ''}`}>
          <Code2 className="h-3.5 w-3.5" /> WGSL Playground
        </button>
        <div className="ml-auto flex items-center gap-3 font-mono-tabular text-[11px] text-white/65">
          <span>{backend}</span>
          <span>{fps} FPS</span>
          {tab === 'particles' && (
            <button type="button" onClick={capturePng} className="nos-btn py-1 text-[11px]">
              <Camera className="h-3.5 w-3.5" /> Capture PNG
            </button>
          )}
        </div>
      </div>

      {tab === 'particles' ? (
        <div className="relative flex min-h-0 flex-1 flex-col">
          <canvas
            ref={canvasRef}
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              pointerRef.current = {
                x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
                y: 1 - ((e.clientY - rect.top) / rect.height) * 2,
              };
            }}
            className="h-full w-full cursor-crosshair"
          />
          <div className="nos-glass-strong absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3 py-2 text-xs">
            <div className="flex flex-wrap gap-1">
              {(['vortex', 'gravity', 'orbit', 'repel'] as ForceMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setForceMode(m)}
                  className={`nos-btn py-1 px-2.5 capitalize text-[11px] ${forceMode === m ? 'nos-btn-primary' : ''}`}
                >
                  {m}
                </button>
              ))}
            </div>
            <select
              value={particleCount}
              onChange={(e) => setParticleCount(Number(e.target.value))}
              className="nos-input w-36 py-1 text-[11px] font-mono-tabular"
            >
              <option value={4096}>4,096 quads</option>
              <option value={16384}>16,384 quads</option>
              <option value={32768}>32,768 quads</option>
              <option value={65536}>65,536 quads</option>
            </select>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-4 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {Object.keys(WGSL_PRESETS).map((name) => (
              <button key={name} type="button" onClick={() => setWgslCode(WGSL_PRESETS[name])} className="nos-btn py-1 text-[11px]">
                {name}
              </button>
            ))}
            <button type="button" onClick={compileWgslCheck} className="nos-btn nos-btn-primary ml-auto py-1 text-[11px]">
              Compile & Validate
            </button>
          </div>
          <textarea
            value={wgslCode}
            onChange={(e) => setWgslCode(e.target.value)}
            className="flex-1 resize-none rounded-2xl border border-[var(--nos-border)] bg-black/40 p-4 font-mono-tabular text-xs leading-relaxed outline-none"
            spellCheck={false}
          />
          <pre className="rounded-xl border border-[var(--nos-border)] bg-black/30 p-3 font-mono-tabular text-[11px] text-emerald-300 whitespace-pre-wrap">
            {diagnostics}
          </pre>
        </div>
      )}
    </div>
  );
};

export default GPULabApp;
