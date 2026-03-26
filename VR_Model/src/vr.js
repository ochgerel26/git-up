import * as THREE from 'three';
import { VRButton } from 'three/examples/jsm/Addons.js';
import { HDRLoader } from 'three/examples/jsm/Addons.js';
import { XRControllerModelFactory } from 'three/examples/jsm/webxr/XRControllerModelFactory.js';
import {
    initCore, camera, scene, renderer,
    deviceMeshes, modelLoader,
    setupOrbitControls, showPanel, applyHighlight, getRootModel,
} from './main.js';
import { DEVICE_INFO } from './data.js';

// ── VR locals ─────────────────────────────────────────────────
let orbitCtrl;
let ctrl1, ctrl2, grip1, grip2;
let ray1, ray2;
let vrBrowserPanel = null;
let vrSelected = null;
let vrHovered = null;
let factory;
let cameraGroup = new THREE.Group(); 
const clock = new THREE.Clock();  

const _raycaster = new THREE.Raycaster();

const VR_CONTROLS = {
    triggerSensitivity: 0.8,
    gripSensitivity: 0.7,
    thumbstickDeadzone: 0.2,
    hapticFeedback: true,
};

// Site list - URL-уудаа энд бөглөөрэй
const ROOMS = [
    { label: 'Лекцийн тэнхим', url: '../RoomVR-main/View.html' },
    { label: 'Туршилтын тэнхим',          url: 'index.html' },
];

// ═════════════════════════════════════════════════════════════
//  INIT
// ═════════════════════════════════════════════════════════════
export async function initVR() {
    await initCore('VR');

    scene.add(cameraGroup);
    cameraGroup.add(camera);

    camera.position.set(-7.5, 2.5, 0);
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 0.35;

    orbitCtrl = setupOrbitControls();

    // 1. Environment Map
    new HDRLoader().load('/resources/envmap.hdr', texture => {
        texture.mapping = THREE.EquirectangularReflectionMapping;
        scene.background = texture;
        scene.environment = texture;
        [...deviceMeshes, modelLoader.m_table].forEach(m => { if(m) m.visible = true; });
    });

    // 2. VR Button with DOM Overlay
    const sessionInit = {
        optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking', 'layers', 'dom-overlay'],
        domOverlay: { root: document.body }
    };
    
    document.body.appendChild(VRButton.createButton(renderer, sessionInit));

    buildBackButton(); // EXIT VR товч (DOM)
    

    factory = new XRControllerModelFactory();

    // Контроллер 1
    ctrl1 = renderer.xr.getController(0);
    ctrl1.addEventListener('selectstart', () => onTrigger(ctrl1));
    ctrl1.addEventListener('squeezestart', () => onGrip(ctrl1, 'start'));
    cameraGroup.add(ctrl1);

    grip1 = renderer.xr.getControllerGrip(0);
    grip1.add(factory.createControllerModel(grip1));
    cameraGroup.add(grip1);

    // Контроллер 2
    ctrl2 = renderer.xr.getController(1);
    ctrl2.addEventListener('selectstart', () => onTrigger(ctrl2));
    ctrl2.addEventListener('squeezestart', () => onGrip(ctrl2, 'start'));
    cameraGroup.add(ctrl2);

    grip2 = renderer.xr.getControllerGrip(1);
    grip2.add(factory.createControllerModel(grip2));
    cameraGroup.add(grip2);

    ray1 = buildRay(); ctrl1.add(ray1);
    ray2 = buildRay(); ctrl2.add(ray2);

    buildBrowserPanel();

    // ── XR session events ────────────────────────────────────
    renderer.xr.addEventListener('sessionstart', () => {
        if (orbitCtrl) orbitCtrl.enabled = false;
        
        const elements = ['vr-back-btn', ];
        elements.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.classList.add('vr-visible');
        });
        logVRSessionStart();
    });

    renderer.xr.addEventListener('sessionend', () => {
        if (orbitCtrl) orbitCtrl.enabled = true;

        if (vrBrowserPanel) {
            vrBrowserPanel.visible = false;
        }
        
        const elements = ['vr-back-btn',];
        elements.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.classList.remove('vr-visible');
        });
        logVRSessionEnd();
    });

    renderer.setAnimationLoop(renderVR);
}

function updateVRHover() {
    // Контроллер бэлэн эсэхийг шалгах (ихэвчлэн баруун гар: ctrl2)
    const activeCtrl = ctrl2 || ctrl1;
    if (!activeCtrl) return;

    const origin = new THREE.Vector3();
    const direction = new THREE.Vector3(0, 0, -1);
    const rot = new THREE.Matrix4().extractRotation(activeCtrl.matrixWorld);
    origin.setFromMatrixPosition(activeCtrl.matrixWorld);
    direction.applyMatrix4(rot).normalize();

    _raycaster.set(origin, direction);

    const hits = _raycaster.intersectObjects(deviceMeshes, true);
    const tip = document.getElementById('tip');

    if (hits.length > 0) {
        const root = getRootModel(hits[0].object);
        if (vrHovered && vrHovered !== root) applyHighlight(vrHovered, false);
        vrHovered = root;
        applyHighlight(root, true);

        if (tip) {
            const info = DEVICE_INFO[root.userData.key];
            tip.style.display = 'block';
            tip.style.left = '50%';
            tip.style.top = '65%';
            tip.textContent = (info?.name ?? 'Төхөөрөмж') + ' — Trigger дарж үзэх';
        }
    } else {
        if (vrHovered) {
            applyHighlight(vrHovered, false);
            vrHovered = null;
        }
        if (tip) tip.style.display = 'none';
    }
}

function buildRay() {
    const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 0, -1),
    ]);
    const mat = new THREE.LineBasicMaterial({
        color: 0x00f5ff,
        transparent: true,
        opacity: 0.5,
    });
    const line = new THREE.Line(geo, mat);
    line.scale.z = 10;
    return line;
}

function onTrigger(controller) {
    if (VR_CONTROLS.hapticFeedback && controller.hapticActuators?.length > 0) {
        controller.hapticActuators[0].pulse(VR_CONTROLS.triggerSensitivity, 100);
    }

    const origin = new THREE.Vector3();
    const direction = new THREE.Vector3(0, 0, -1);
    const rot = new THREE.Matrix4().extractRotation(controller.matrixWorld);
    origin.setFromMatrixPosition(controller.matrixWorld);
    direction.applyMatrix4(rot).normalize();
    _raycaster.set(origin, direction);

    if (vrBrowserPanel?.visible) {
        const panelHits = _raycaster.intersectObject(vrBrowserPanel);
        if (panelHits.length > 0) {
            handlePanelHit(panelHits[0].uv);
            return;
        }
    }

    const meshHits = _raycaster.intersectObjects(deviceMeshes, true);
    if (meshHits.length > 0) {
        selectModelVR(meshHits[0].object);
    } else {
        deselectVR();
    }
}

function onGrip(controller, eventType) {
    if (eventType === 'start' && vrBrowserPanel) {
        vrBrowserPanel.visible = !vrBrowserPanel.visible;
        if (vrBrowserPanel.visible) {
            const headPos = new THREE.Vector3(), dir = new THREE.Vector3();
            camera.getWorldPosition(headPos);
            camera.getWorldDirection(dir);
            vrBrowserPanel.position.copy(headPos).addScaledVector(dir, 1.3);
            vrBrowserPanel.lookAt(headPos);
        }
    }
}

function updateThumbstickInput(deltaTime) {
    const session = renderer.xr.getSession();
    if (!session) return;

    for (const source of session.inputSources) {
        if (source.handedness === 'left' && source.gamepad) {
            const axes = source.gamepad.axes;
            const thumbX = axes[2] || axes[0]; 
            const thumbY = axes[3] || axes[1];
            const moveSpeed = 3.0 * deltaTime; 

            if (Math.abs(thumbX) > 0.1 || Math.abs(thumbY) > 0.1) {
                const direction = new THREE.Vector3();
                camera.getWorldDirection(direction);
                direction.y = 0;
                direction.normalize();
                const sideDir = new THREE.Vector3().crossVectors(camera.up, direction).normalize();

                cameraGroup.position.addScaledVector(direction, -thumbY * moveSpeed);
                cameraGroup.position.addScaledVector(sideDir, -thumbX * moveSpeed);
            }
        }
    }
}

function selectModelVR(mesh) {
    const root = getRootModel(mesh);
    if (vrSelected && vrSelected !== root) applyHighlight(vrSelected, false);
    vrSelected = root;
    applyHighlight(root, true);
    const info = DEVICE_INFO[root.userData.key];
    if (info) {
        showPanel(info, root);
        positionPopupCenter();
    }
}

function deselectVR() {
    if (vrSelected) { applyHighlight(vrSelected, false); vrSelected = null; }
    const popup = document.getElementById('popup');
    if (popup) popup.style.display = 'none';
}

function positionPopupCenter() {
    const popup = document.getElementById('popup');
    if (!popup) return;
    requestAnimationFrame(() => {
        popup.style.left = ((innerWidth - popup.offsetWidth) / 2) + 'px';
        popup.style.top  = ((innerHeight - popup.offsetHeight) / 2) + 'px';
    });
}

// ═════════════════════════════════════════════════════════════
//  VR BROWSER PANEL (Canvas)
// ═════════════════════════════════════════════════════════════
function buildBrowserPanel() {
    const W = 900, H = 600;
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    drawPanel(canvas);

    const texture = new THREE.CanvasTexture(canvas);
    const geo = new THREE.PlaneGeometry(1.6, 0.9);
    const mat = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide });

    vrBrowserPanel = new THREE.Mesh(geo, mat);
    vrBrowserPanel.visible = false;
    vrBrowserPanel.userData = { canvas, texture, W, H };
    scene.add(vrBrowserPanel);
}

function drawPanel(canvas) {
    const W = canvas.width, H = canvas.height;
    const ctx = canvas.getContext('2d');

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(10, 20, 40, 0.95)'; 
    rrect(ctx, 0, 0, W, H, 20); ctx.fill();
    
    ctx.fillStyle = '#00f5ff';
    ctx.font = 'bold 40px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('📁 NETWORK LABORATORIES', W / 2, 75);

    const bW = 540, bH = 70, gap = 20;
    const startY = 150;

    ROOMS.forEach((lab, i) => {
        const col = i % 2, row = Math.floor(i / 2);
        const x = (W - (2 * bW + gap)) / 2 + col * (bW + gap);
        const y = startY + row * (bH + gap);

        ctx.fillStyle = 'rgba(0, 245, 255, 0.1)';
        ctx.strokeStyle = 'rgba(0, 245, 255, 0.4)';
        rrect(ctx, x, y, bW, bH, 12); ctx.fill(); ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 24px Arial';
        ctx.fillText(lab.label, x + bW / 2, y + bH / 2 + 10);
        lab._hit = { x, y, w: bW, h: bH };
    });

    // EXIT VR товч
    const exitW = 360, exitH = 70;
    const exitX = (W - exitW) / 2, exitY = H - 300;

    ctx.fillStyle = 'rgba(255, 50, 80, 0.2)';
    ctx.strokeStyle = '#ff3250';
    rrect(ctx, exitX, exitY, exitW, exitH, 12); ctx.fill(); ctx.stroke();

    ctx.fillStyle = '#ff3250';
    ctx.font = 'bold 30px Arial';
    ctx.fillText('✖ EXIT VR', W / 2, exitY + exitH / 2 + 10);
    canvas._exitHit = { x: exitX, y: exitY, w: exitW, h: exitH };
}

function handlePanelHit(uv) {
    if (!uv) return;
    const { W, H, canvas } = vrBrowserPanel.userData;
    const px = uv.x * W, py = (1 - uv.y) * H;

    // EXIT VR дарвал
    const exit = canvas._exitHit;
    if (exit && px >= exit.x && px <= exit.x + exit.w && py >= exit.y && py <= exit.y + exit.h) {
        const session = renderer.xr.getSession();
        if (session) session.end();
        return;
    }

    // Labs дарвал
    ROOMS.forEach(lab => {
        const hit = lab._hit;
        if (hit && px >= hit.x && px <= hit.x + hit.w && py >= hit.y && py <= hit.y + hit.h) {
            const session = renderer.xr.getSession();
            if (session) {
                session.end().then(() => { window.location.href = lab.url; });
            } else {
                window.location.href = lab.url;
            }
        }
    });
}

function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
}

function buildBackButton() {
    const btn = document.createElement('button');
    btn.id = 'vr-back-btn'; 
    btn.textContent = '✖ EXIT VR';
    btn.onclick = (e) => {
        const session = renderer.xr.getSession();
        if (session) session.end();
    };
    document.body.appendChild(btn);
}


function logVRSessionStart() { console.log('%c[VR Started]', 'color: #00ff88;'); }
function logVRSessionEnd() { console.log('%c[VR Ended]', 'color: #ff3860;'); }

function renderVR() {
    const dt = clock.getDelta();
    if (renderer.xr.isPresenting) {
        updateThumbstickInput(dt);
        updateVRHover();
    } else {
        if (orbitCtrl) orbitCtrl.update();
    }
    renderer.render(scene, camera);
}