import * as THREE from 'three';

// ----------------------------------------------------
// SCENE, CAMERA, RENDERER
// ----------------------------------------------------
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87ceeb);
scene.fog = new THREE.FogExp2(0x87ceeb, 0.012);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1200);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(window.devicePixelRatio);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.appendChild(renderer.domElement);

// ----------------------------------------------------
// LIGHTING
// ----------------------------------------------------
const ambientLight = new THREE.AmbientLight(0xffffff, 0.58);
scene.add(ambientLight);

const dirLight = new THREE.DirectionalLight(0xfffff0, 1.35);
dirLight.position.set(120, 220, 70);
dirLight.castShadow = true;
dirLight.shadow.mapSize.width = 2048;
dirLight.shadow.mapSize.height = 2048;
dirLight.shadow.camera.near = 0.5;
dirLight.shadow.camera.far = 500;
const d = 120;
dirLight.shadow.camera.left = -d;
dirLight.shadow.camera.right = d;
dirLight.shadow.camera.top = d;
dirLight.shadow.camera.bottom = -d;
scene.add(dirLight);

// ----------------------------------------------------
// AUDIO
// ----------------------------------------------------
class SoundManager {
    constructor() {
        this.ctx = null;
    }

    init() {
        if (this.ctx) return;
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        this.ctx = new Ctx();
    }

    envelope(gainNode, start, attack, decay, peak) {
        gainNode.gain.setValueAtTime(0.0001, start);
        gainNode.gain.exponentialRampToValueAtTime(peak, start + attack);
        gainNode.gain.exponentialRampToValueAtTime(0.0001, start + attack + decay);
    }

    playSine(freq, duration, gain = 0.2) {
        if (!this.ctx) return;
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const amp = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        this.envelope(amp, now, 0.005, duration, gain);
        osc.connect(amp).connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + duration + 0.03);
    }

    playNoise(duration, frequency, gain = 0.2) {
        if (!this.ctx) return;
        const now = this.ctx.currentTime;
        const bufferSize = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
        const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let index = 0; index < bufferSize; index++) {
            data[index] = Math.random() * 2 - 1;
        }
        const src = this.ctx.createBufferSource();
        src.buffer = buffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(frequency, now);
        filter.Q.setValueAtTime(1.4, now);
        const amp = this.ctx.createGain();
        this.envelope(amp, now, 0.002, duration, gain);
        src.connect(filter).connect(amp).connect(this.ctx.destination);
        src.start(now);
        src.stop(now + duration + 0.03);
    }

    shoot(type) {
        if (type === 'shotgun') {
            this.playNoise(0.07, 450, 0.42);
            this.playSine(90, 0.05, 0.25);
        } else {
            this.playNoise(0.04, 900, 0.3);
            this.playSine(120, 0.03, 0.2);
        }
    }

    mine() {
        this.playSine(360, 0.04, 0.18);
        this.playNoise(0.015, 1500, 0.14);
    }

    build() {
        this.playSine(620, 0.03, 0.14);
    }

    hit() {
        this.playSine(1200, 0.04, 0.15);
    }

    kill() {
        this.playSine(900, 0.05, 0.16);
        setTimeout(() => this.playSine(1300, 0.07, 0.18), 45);
    }

    damage() {
        this.playSine(110, 0.08, 0.22);
    }

    reload() {
        this.playNoise(0.02, 2200, 0.12);
        setTimeout(() => this.playNoise(0.02, 1800, 0.12), 180);
    }

    footstep() {
        this.playNoise(0.012, 350, 0.05);
    }

    jump() {
        this.playSine(420, 0.04, 0.08);
    }
}

const sound = new SoundManager();

// ----------------------------------------------------
// WORLD / COLLISION SETUP
// ----------------------------------------------------
const collidableObjects = [];
const treePositions = [];
const buildPieces = [];
const resourceHitboxes = [];

const groundMat = new THREE.MeshStandardMaterial({ roughness: 1.0, color: 0x4ade80 });
const groundCanvas = document.createElement('canvas');
groundCanvas.width = 512;
groundCanvas.height = 512;
const gctx = groundCanvas.getContext('2d');
gctx.fillStyle = '#4ade80';
gctx.fillRect(0, 0, 512, 512);
gctx.strokeStyle = 'rgba(0,0,0,0.05)';
for (let i = 0; i < 512; i += 32) {
    gctx.beginPath();
    gctx.moveTo(i, 0);
    gctx.lineTo(i, 512);
    gctx.stroke();
    gctx.beginPath();
    gctx.moveTo(0, i);
    gctx.lineTo(512, i);
    gctx.stroke();
}
const groundTex = new THREE.CanvasTexture(groundCanvas);
groundTex.wrapS = THREE.RepeatWrapping;
groundTex.wrapT = THREE.RepeatWrapping;
groundTex.repeat.set(20, 20);
groundMat.map = groundTex;

const ground = new THREE.Mesh(new THREE.PlaneGeometry(320, 320), groundMat);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
ground.userData = { type: 'ground' };
scene.add(ground);
collidableObjects.push(ground);

const woodMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.92 });
const leafMat = new THREE.MeshStandardMaterial({ color: 0x228b22, roughness: 0.82 });
const rockMat = new THREE.MeshStandardMaterial({ color: 0x838383, roughness: 0.85 });

for (let i = 0; i < 40; i++) {
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.75, 4.2), woodMat);
    trunk.position.y = 2.1;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    tree.add(trunk);

    const leaves = new THREE.Mesh(new THREE.DodecahedronGeometry(2.5, 1), leafMat);
    leaves.position.y = 5.1;
    leaves.castShadow = true;
    leaves.receiveShadow = true;
    tree.add(leaves);

    tree.position.set((Math.random() - 0.5) * 260, 0, (Math.random() - 0.5) * 260);
    if (tree.position.length() < 14) tree.position.x += 28;

    scene.add(tree);
    treePositions.push(tree.position.clone());

    const hitbox = new THREE.Mesh(
        new THREE.BoxGeometry(2, 6, 2),
        new THREE.MeshBasicMaterial({ visible: false })
    );
    hitbox.position.copy(tree.position);
    hitbox.position.y = 3;
    hitbox.userData = { type: 'resource', resource: 'tree', parent: tree };
    scene.add(hitbox);
    collidableObjects.push(hitbox);
    resourceHitboxes.push(hitbox);
}

for (let i = 0; i < 20; i++) {
    const rockSize = 1 + Math.random() * 2;
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rockSize, 0), rockMat);
    rock.position.set((Math.random() - 0.5) * 240, rockSize * 0.4, (Math.random() - 0.5) * 240);
    rock.rotation.set(Math.random(), Math.random(), Math.random());
    rock.castShadow = true;
    rock.receiveShadow = true;
    scene.add(rock);

    const rockHitbox = new THREE.Mesh(
        new THREE.BoxGeometry(rockSize * 1.6, rockSize * 1.2, rockSize * 1.6),
        new THREE.MeshBasicMaterial({ visible: false })
    );
    rockHitbox.position.copy(rock.position);
    rockHitbox.userData = { type: 'resource', resource: 'rock', parent: rock };
    scene.add(rockHitbox);
    collidableObjects.push(rockHitbox);
    resourceHitboxes.push(rockHitbox);
}

function addSimpleBuilding(x, z) {
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xcdb79e, roughness: 0.9 });
    const size = 8;
    const height = 5;
    const t = 0.35;

    const walls = [
        { p: [0, height / 2, size / 2], s: [size, height, t] },
        { p: [0, height / 2, -size / 2], s: [size, height, t] },
        { p: [size / 2, height / 2, 0], s: [t, height, size] },
        { p: [-size / 2, height / 2, 0], s: [t, height, size] }
    ];

    walls.forEach((wall) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(...wall.s), wallMat);
        mesh.position.set(x + wall.p[0], wall.p[1], z + wall.p[2]);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData = { type: 'static' };
        scene.add(mesh);
        collidableObjects.push(mesh);
    });

    const roof = new THREE.Mesh(new THREE.BoxGeometry(size + 1, t, size + 1), wallMat);
    roof.position.set(x, height, z);
    roof.castShadow = true;
    roof.receiveShadow = true;
    roof.userData = { type: 'static' };
    scene.add(roof);
    collidableObjects.push(roof);
}

addSimpleBuilding(32, 24);
addSimpleBuilding(-42, 24);
addSimpleBuilding(8, -52);
addSimpleBuilding(-30, -36);

// ----------------------------------------------------
// STORM
// ----------------------------------------------------
let stormRadius = 150;
const stormGeo = new THREE.CylinderGeometry(1, 1, 170, 72, 1, true);
const stormMat = new THREE.MeshBasicMaterial({
    color: 0xff00ff,
    transparent: true,
    opacity: 0.2,
    side: THREE.DoubleSide
});
const stormMesh = new THREE.Mesh(stormGeo, stormMat);
stormMesh.position.y = 85;
scene.add(stormMesh);

const stormInner = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 170, 40, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xaa00ff, transparent: true, opacity: 0.12, side: THREE.DoubleSide })
);
stormInner.scale.set(0.94, 1, 0.94);
stormMesh.add(stormInner);

// ----------------------------------------------------
// PLAYER MODEL
// ----------------------------------------------------
const player = new THREE.Group();
player.position.set(0, 5, 0);
scene.add(player);

function makeCanvasTexture(baseColor, type) {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = baseColor;
    ctx.fillRect(0, 0, size, size);
    
    const imgData = ctx.getImageData(0, 0, size, size);
    const data = imgData.data;
    for(let i=0; i<data.length; i+=4) {
        let noise = 0;
        if (type === 'denim') noise = (Math.random() - 0.5) * 40;
        else if (type === 'skin') noise = (Math.random() - 0.5) * 10;
        else if (type === 'shirt') noise = (Math.random() - 0.5) * 20;
        else noise = (Math.random() - 0.5) * 15;
        
        data[i] = Math.min(255, Math.max(0, data[i] + noise));
        data[i+1] = Math.min(255, Math.max(0, data[i+1] + noise));
        data[i+2] = Math.min(255, Math.max(0, data[i+2] + noise));
    }
    ctx.putImageData(imgData, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
}

const mats = {
    skin: new THREE.MeshStandardMaterial({ map: makeCanvasTexture('#ffccaa', 'skin'), roughness: 0.62 }),
    shirt: new THREE.MeshStandardMaterial({ map: makeCanvasTexture('#2563eb', 'shirt'), roughness: 0.7 }),
    pants: new THREE.MeshStandardMaterial({ map: makeCanvasTexture('#1e3a8a', 'denim'), roughness: 0.8 }),
    shoes: new THREE.MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.9 }),
    hair: new THREE.MeshStandardMaterial({ color: 0x4a3b22, roughness: 1.0 }),
    vest: new THREE.MeshStandardMaterial({ map: makeCanvasTexture('#2d3748', 'fabric'), roughness: 0.8 }),
    face: new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.2 }),
};

function createLimbSegment(radius, length, mat) {
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 4, 12), mat);
    mesh.position.y = -(length / 2 + radius);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return group;
}

// Pelvis/root joint
const pelvisGroup = new THREE.Group();
player.add(pelvisGroup);

// Torso
const torsoJoint = new THREE.Group();
torsoJoint.position.y = 1.0;
pelvisGroup.add(torsoJoint);

// Wider shoulders and chest for human proportion
const chest = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.55, 0.35), mats.shirt);
chest.position.y = 0.35;
// Add neck
const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.2, 12), mats.skin);
neck.position.y = 0.7;
chest.add(neck);
// Add pelvis
const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.3, 0.35), mats.pants);
pelvis.position.y = 0.85; // attach to pelvisGroup instead of chest
pelvisGroup.add(pelvis);

chest.castShadow = true;
torsoJoint.add(chest);

const vest = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.5, 0.38), mats.vest);
vest.position.y = 0.38;
vest.castShadow = true;
torsoJoint.add(vest);

// Head
const headGroup = new THREE.Group();
headGroup.position.y = 0.95;
torsoJoint.add(headGroup);

// Humanoid head, not perfectly spherical
const head = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.1, 12, 16), mats.skin);
head.castShadow = true;
headGroup.add(head);

const hair = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 0.1, 12, 16), mats.hair);
hair.position.y = 0.08;
hair.position.z = -0.02;
hair.rotation.x = -0.1;
hair.castShadow = true;
headGroup.add(hair);

// Add ears
const earL = new THREE.Mesh(new THREE.SphereGeometry(0.06), mats.skin);
earL.position.set(-0.25, 0, 0);
headGroup.add(earL);
const earR = new THREE.Mesh(new THREE.SphereGeometry(0.06), mats.skin);
earR.position.set(0.25, 0, 0);
headGroup.add(earR);

const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 0.04), mats.face);
eyeL.position.set(-0.1, 0.05, -0.23);
headGroup.add(eyeL);

const eyeR = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 0.04), mats.face);
eyeR.position.set(0.1, 0.05, -0.23);
headGroup.add(eyeR);

// Arms
const leftArm = new THREE.Group();
leftArm.position.set(-0.45, 0.6, 0);
torsoJoint.add(leftArm);
const lShoulder = new THREE.Mesh(new THREE.SphereGeometry(0.14), mats.shirt);
leftArm.add(lShoulder);
const lUpperArm = createLimbSegment(0.12, 0.22, mats.shirt);
leftArm.add(lUpperArm);

const leftElbow = new THREE.Group();
leftElbow.position.y = -0.46; 
lUpperArm.add(leftElbow);
const lLowerArm = createLimbSegment(0.1, 0.28, mats.skin);
leftElbow.add(lLowerArm);

const leftHand = new THREE.Group();
leftHand.position.y = -0.45;
lLowerArm.add(leftHand);
// Left hand mesh (fingers)
const lHandMesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.15, 0.12), mats.skin);
lHandMesh.position.y = -0.05;
leftHand.add(lHandMesh);

const rightArm = new THREE.Group();
rightArm.position.set(0.45, 0.6, 0);
torsoJoint.add(rightArm);
const rShoulder = new THREE.Mesh(new THREE.SphereGeometry(0.14), mats.shirt);
rightArm.add(rShoulder);
const rUpperArm = createLimbSegment(0.12, 0.22, mats.shirt);
rightArm.add(rUpperArm);

const rightElbow = new THREE.Group();
rightElbow.position.y = -0.46;
rUpperArm.add(rightElbow);
const rLowerArm = createLimbSegment(0.1, 0.28, mats.skin);
rightElbow.add(rLowerArm);

const rightHand = new THREE.Group();
rightHand.position.y = -0.45;
rLowerArm.add(rightHand);
const rHandMesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.15, 0.12), mats.skin);
rHandMesh.position.y = -0.05;
rightHand.add(rHandMesh);

// Legs
const legsGroup = new THREE.Group();
pelvisGroup.add(legsGroup);

const leftLeg = new THREE.Group();
leftLeg.position.set(-0.2, 0.95, 0); 
legsGroup.add(leftLeg);
const lThigh = createLimbSegment(0.15, 0.38, mats.pants);
leftLeg.add(lThigh);

const leftKnee = new THREE.Group();
leftKnee.position.y = -0.68; 
lThigh.add(leftKnee);
const lCalf = createLimbSegment(0.12, 0.38, mats.skin); // Lower legs visible under shorts? No, pants material
const lCalfMesh = lCalf.children[0];
lCalfMesh.material = mats.pants;
leftKnee.add(lCalf);

const leftShoe = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.15, 0.32), mats.shoes);
leftShoe.position.set(0, -0.65, -0.08);
leftShoe.castShadow = true;
lCalf.add(leftShoe);

const rightLeg = new THREE.Group();
rightLeg.position.set(0.2, 0.95, 0); 
legsGroup.add(rightLeg);
const rThigh = createLimbSegment(0.15, 0.38, mats.pants);
rightLeg.add(rThigh);

const rightKnee = new THREE.Group();
rightKnee.position.y = -0.68; 
rThigh.add(rightKnee);
const rCalf = createLimbSegment(0.12, 0.38, mats.pants);
rightKnee.add(rCalf);

const rightShoe = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.15, 0.32), mats.shoes);
rightShoe.position.set(0, -0.65, -0.08);
rightShoe.castShadow = true;
rCalf.add(rightShoe);

const toolGroup = new THREE.Group();
const handle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.05, 1.0, 8),
    new THREE.MeshStandardMaterial({ color: 0x7a4e24, roughness: 0.8 })
);
// Shift handle so that y=0 is near the bottom of the handle
handle.position.y = 0.4;
const bladeMat = new THREE.MeshStandardMaterial({ color: 0x888888, metalness: 0.8, roughness: 0.3 });
const blade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.15, 0.9), bladeMat);
blade.position.y = 0.9;
const pickSpike = new THREE.Mesh(new THREE.CylinderGeometry(0, 0.08, 0.4, 4), bladeMat);
pickSpike.position.set(0, 0.9, -0.45);
pickSpike.rotation.x = -Math.PI / 2;
const pickSpike2 = new THREE.Mesh(new THREE.CylinderGeometry(0, 0.08, 0.4, 4), bladeMat);
pickSpike2.position.set(0, 0.9, 0.45);
pickSpike2.rotation.x = Math.PI / 2;

toolGroup.add(handle);
toolGroup.add(blade);
toolGroup.add(pickSpike);
toolGroup.add(pickSpike2);
toolGroup.position.set(0, -0.1, -0.15); // Attach point at rightHand

// Rotate so the handle points forward (-Z) and slightly up
toolGroup.rotation.x = -Math.PI / 2 + Math.PI / 8;
rightHand.add(toolGroup);

const rifleGroup = new THREE.Group();
const gunMetal = new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.6, roughness: 0.5 });
const gunTrim = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8 });
const rifleBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.8, 8), gunMetal);
rifleBarrel.rotation.x = -Math.PI / 2;
rifleBarrel.position.set(0, 0.05, -0.4);
const rifleBody = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.5), gunMetal);
rifleBody.position.set(0, 0, 0.1);
const rifleMag = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.25, 0.15), gunTrim);
rifleMag.position.set(0, -0.15, 0.05);
rifleMag.rotation.x = 0.2;
const rifleGrip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 0.1), gunTrim);
rifleGrip.position.set(0, -0.15, 0.25);
rifleGrip.rotation.x = -0.2;
const rifleStock = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.25, 0.35), gunTrim);
rifleStock.position.set(0, -0.05, 0.45);
const rifleScope = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.2, 8), gunTrim);
rifleScope.rotation.x = -Math.PI / 2;
rifleScope.position.set(0, 0.12, 0.05);

rifleGroup.add(rifleBarrel);
rifleGroup.add(rifleBody);
rifleGroup.add(rifleMag);
rifleGroup.add(rifleGrip);
rifleGroup.add(rifleStock);
rifleGroup.add(rifleScope);

// Attach point for right hand holding grip
rifleGroup.position.set(0, 0.15, -0.2);
rifleGroup.visible = false;
rightHand.add(rifleGroup);

const shotgunGroup = new THREE.Group();
const sgWood = new THREE.MeshStandardMaterial({ color: 0x4a3018, roughness: 0.9 });
const sgMetal = new THREE.MeshStandardMaterial({ color: 0x333333, metalness: 0.5, roughness: 0.6 });

const sgBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.7, 8), sgMetal);
sgBarrel.rotation.x = -Math.PI / 2;
sgBarrel.position.set(0, 0.08, -0.25);
const sgTube = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.65, 8), sgMetal);
sgTube.rotation.x = -Math.PI / 2;
sgTube.position.set(0, 0.02, -0.22);
const sgBody = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.15, 0.3), sgMetal);
sgBody.position.set(0, 0.05, 0.2);
const sgPump = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.25), sgWood);
sgPump.position.set(0, 0, -0.15);
const sgStock = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.2, 0.35), sgWood);
sgStock.position.set(0, -0.05, 0.45);
sgStock.rotation.x = 0.1;

shotgunGroup.add(sgBarrel);
shotgunGroup.add(sgTube);
shotgunGroup.add(sgBody);
shotgunGroup.add(sgPump);
shotgunGroup.add(sgStock);

shotgunGroup.position.set(0, 0.15, -0.2);
shotgunGroup.visible = false;
rightHand.add(shotgunGroup);

const rifleMuzzle = new THREE.PointLight(0xffaa00, 0, 8);
rifleGroup.add(rifleMuzzle);
rifleMuzzle.position.set(0, 0.05, -0.9);

const sgMuzzle = new THREE.PointLight(0xffaa00, 0, 10);
shotgunGroup.add(sgMuzzle);
sgMuzzle.position.set(0, 0.08, -0.7);

// ----------------------------------------------------
// CAMERA RIG
// ----------------------------------------------------
const cameraRig = new THREE.Group();
cameraRig.rotation.order = 'YXZ';
scene.add(cameraRig);
cameraRig.add(camera);

// ----------------------------------------------------
// GAME STATE
// ----------------------------------------------------
let isLocked = false;
let isDead = false;
let isADS = false;
let yaw = 0;
let pitch = 0;
let adsFactor = 0;

let materials = 100;
let health = 100;
let shield = 50;

let kills = 0;
let aliveCount = 15;
const gameStartTime = performance.now();

let currentSlot = 1;
let mouseLeftDown = false;
let isSwinging = false;
let swingProgress = 0;
let isReloading = false;
let reloadUntil = 0;
const activeProjectiles = [];

let crosshairSpread = 0;
let shakeAmount = 0;
let shakeDecay = 0;
let stepAccumulator = 0;

const keys = { w: false, a: false, s: false, d: false, space: false, shift: false, equal: false };

const weapons = {
    1: { name: 'Pickaxe', type: 'melee', damage: 20, range: 6, cooldown: 0.35, lastShot: 0 },
    2: {
        name: 'AR',
        type: 'projectile',
        damage: 27,
        range: 160,
        cooldown: 0.12,
        lastShot: 0,
        magSize: 30,
        ammo: 30,
        reserveAmmo: 180,
        reloadTime: 2.2,
        bloom: 0.014,
        adsBloom: 0.004,
        recoilPitch: 0.011,
        muzzleVelocity: 220,
        gravityScale: 1.0,
        drag: 0.015,
        projectileLifetime: 1.6,
        tracerLength: 1.4,
        tracerColor: 0xffe785,
        falloffStart: 45,
        falloffEnd: 160,
        minDamageMultiplier: 0.62,
        headshotMultiplier: 2,
        ammoElement: 'ammo-ar',
        auto: true
    },
    3: {
        name: 'Shotgun',
        type: 'projectile-multi',
        damage: 15,
        pellets: 8,
        range: 34,
        cooldown: 0.82,
        lastShot: 0,
        magSize: 8,
        ammo: 8,
        reserveAmmo: 40,
        reloadTime: 3.0,
        bloom: 0.08,
        adsBloom: 0.04,
        recoilPitch: 0.04,
        muzzleVelocity: 130,
        gravityScale: 1.4,
        drag: 0.045,
        projectileLifetime: 0.8,
        tracerLength: 0.85,
        tracerColor: 0xffd7a8,
        falloffStart: 9,
        falloffEnd: 34,
        minDamageMultiplier: 0.35,
        headshotMultiplier: 1.45,
        ammoElement: 'ammo-sg',
        auto: false
    }
};

// ----------------------------------------------------
// ENEMIES
// ----------------------------------------------------
const enemyGeo = new THREE.CapsuleGeometry(0.5, 1.2, 4, 8);
const enemies = [];

function createEnemy(index) {
    const mat = new THREE.MeshStandardMaterial({ color: 0xff3333, roughness: 0.45 });
    const mesh = new THREE.Mesh(enemyGeo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.position.set((Math.random() - 0.5) * 250, 1, (Math.random() - 0.5) * 250);
    if (mesh.position.length() < 18) mesh.position.x += 36;
    mesh.userData = { type: 'enemy' };
    scene.add(mesh);
    collidableObjects.push(mesh);

    return {
        id: index + 1,
        mesh,
        health: 100,
        dead: false,
        state: 'patrol',
        patrolTarget: null,
        alertRadius: 46,
        attackRadius: 30,
        fleeRadius: 7,
        speed: 8,
        fireRate: 1.3 + Math.random() * 0.5,
        lastShot: 0,
        accuracy: 0.13 + Math.random() * 0.08,
        damage: 8 + Math.floor(Math.random() * 4)
    };
}

for (let i = 0; i < 15; i++) {
    enemies.push(createEnemy(i));
}

// ----------------------------------------------------
// BUILD PREVIEW
// ----------------------------------------------------
const gridSize = 4;
const buildMaterial = new THREE.MeshStandardMaterial({ color: 0xdeb887, roughness: 0.82 });
const previewGoodMaterial = new THREE.MeshStandardMaterial({ color: 0x00aaff, transparent: true, opacity: 0.38 });
const previewBadMaterial = new THREE.MeshStandardMaterial({ color: 0xff0000, transparent: true, opacity: 0.38 });

let buildMode = null;
let buildPreview = null;

function makeBuildMesh(type, material) {
    if (type === 'wall') return new THREE.Mesh(new THREE.BoxGeometry(gridSize, gridSize, 0.2), material);
    if (type === 'ramp') return new THREE.Mesh(new THREE.BoxGeometry(gridSize, 0.2, gridSize), material);
    return new THREE.Mesh(new THREE.BoxGeometry(gridSize, 0.2, gridSize), material);
}

function toggleBuildMode(type) {
    if (buildMode === type) {
        buildMode = null;
        if (buildPreview) {
            scene.remove(buildPreview);
            buildPreview = null;
        }
        return;
    }

    buildMode = type;
    if (buildPreview) scene.remove(buildPreview);
    buildPreview = makeBuildMesh(type, previewGoodMaterial);
    buildPreview.castShadow = false;
    buildPreview.receiveShadow = false;
    scene.add(buildPreview);
}

function computeBuildPlacement(type) {
    const forward = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const placePos = player.position.clone().add(forward.multiplyScalar(4));
    const snapped = new THREE.Vector3(
        Math.round(placePos.x / gridSize) * gridSize,
        Math.floor(placePos.y / gridSize) * gridSize,
        Math.round(placePos.z / gridSize) * gridSize
    );
    const yRot = Math.round(yaw / (Math.PI / 2)) * (Math.PI / 2);

    if (type === 'wall') {
        snapped.y += gridSize / 2;
    } else if (type === 'ramp') {
        snapped.y += gridSize / 2;
    }

    return { pos: snapped, yRot };
}

function isBuildPlacementBlocked(pos) {
    const tooCloseToPlayer = pos.distanceTo(player.position) < 2;
    if (tooCloseToPlayer) return true;

    for (let i = 0; i < buildPieces.length; i++) {
        const piece = buildPieces[i];
        if (piece.position.distanceTo(pos) < 1.5) return true;
    }

    return false;
}

function placeBuild(type) {
    if (materials < 10) return false;
    const placement = computeBuildPlacement(type);
    if (isBuildPlacementBlocked(placement.pos)) return false;

    const mesh = makeBuildMesh(type, buildMaterial);
    mesh.position.copy(placement.pos);
    mesh.rotation.y = placement.yRot;
    if (type === 'ramp') {
        mesh.rotation.set(0, placement.yRot, 0, 'YXZ');
        mesh.rotateX(-Math.PI / 4);
    }

    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = { type: 'build' };
    scene.add(mesh);
    collidableObjects.push(mesh);
    buildPieces.push(mesh);

    materials -= 10;
    updateHUD();
    sound.build();
    return true;
}

// ----------------------------------------------------
// UI HELPERS
// ----------------------------------------------------
const el = {
    startScreen: document.getElementById('start-screen'),
    hud: document.getElementById('hud'),
    gameOver: document.getElementById('game-over'),
    victory: document.getElementById('victory-screen'),
    healthNum: document.getElementById('health-num'),
    shieldNum: document.getElementById('shield-num'),
    healthBar: document.getElementById('health-bar'),
    shieldBar: document.getElementById('shield-bar'),
    matCount: document.getElementById('mat-count'),
    killCount: document.getElementById('kill-count'),
    aliveCount: document.getElementById('alive-count'),
    ammoAR: document.getElementById('ammo-ar'),
    ammoSG: document.getElementById('ammo-sg'),
    hitMarker: document.getElementById('hit-marker'),
    killFeed: document.getElementById('kill-feed'),
    damageNumbers: document.getElementById('damage-numbers'),
    reloadIndicator: document.getElementById('reload-indicator'),
    minimap: document.getElementById('minimap'),
    finalStats: document.getElementById('final-stats'),
    victoryStats: document.getElementById('victory-stats'),
    slot1: document.getElementById('slot-1'),
    slot2: document.getElementById('slot-2'),
    slot3: document.getElementById('slot-3')
};

const crosshairLines = {
    top: document.querySelector('#crosshair .top'),
    bottom: document.querySelector('#crosshair .bottom'),
    left: document.querySelector('#crosshair .left'),
    right: document.querySelector('#crosshair .right')
};

function formatTime(seconds) {
    const minutes = Math.floor(seconds / 60);
    const sec = seconds % 60;
    return `${minutes}:${String(sec).padStart(2, '0')}`;
}

function updateHUD() {
    el.healthNum.innerText = Math.ceil(health);
    el.shieldNum.innerText = Math.ceil(shield);
    el.healthBar.style.width = `${Math.max(0, health)}%`;
    el.shieldBar.style.width = `${Math.max(0, shield)}%`;
    el.matCount.innerText = materials;
    el.killCount.innerText = kills;
    el.aliveCount.innerText = aliveCount;
    el.ammoAR.innerText = weapons[2].ammo;
    el.ammoSG.innerText = weapons[3].ammo;
}

function setSlots(slot) {
    el.slot1.className = slot === 1 ? 'slot active' : 'slot';
    el.slot2.className = slot === 2 ? 'slot active' : 'slot';
    el.slot3.className = slot === 3 ? 'slot active' : 'slot';
}

function addKillFeedEntry(message) {
    const row = document.createElement('div');
    row.className = 'kill-feed-entry';
    row.innerText = message;
    el.killFeed.appendChild(row);

    while (el.killFeed.children.length > 5) {
        el.killFeed.removeChild(el.killFeed.firstChild);
    }

    setTimeout(() => {
        row.style.opacity = '0';
        row.style.transition = 'opacity 0.45s ease';
        setTimeout(() => row.remove(), 460);
    }, 4500);
}

function triggerHitMarker() {
    el.hitMarker.style.opacity = 1;
    setTimeout(() => {
        el.hitMarker.style.opacity = 0;
    }, 140);
}

function showDamageNumber(worldPos, amount, headshot = false) {
    const projected = worldPos.clone().project(camera);
    const x = (projected.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-projected.y * 0.5 + 0.5) * window.innerHeight;

    const number = document.createElement('div');
    number.className = `damage-number${headshot ? ' headshot' : ''}`;
    number.innerText = amount;
    number.style.left = `${x}px`;
    number.style.top = `${y}px`;
    el.damageNumbers.appendChild(number);
    setTimeout(() => number.remove(), 820);
}

function updateCrosshair(delta) {
    crosshairSpread = THREE.MathUtils.lerp(crosshairSpread, 0.08, delta * 4);
    if (!keys.shift) {
        crosshairSpread = THREE.MathUtils.lerp(crosshairSpread, 0, delta * 8);
    }

    const spread = 3 + crosshairSpread * 24;
    crosshairLines.top.style.transform = `translateX(-50%) translateY(-${spread}px)`;
    crosshairLines.bottom.style.transform = `translateX(-50%) translateY(${spread}px)`;
    crosshairLines.left.style.transform = `translateY(-50%) translateX(-${spread}px)`;
    crosshairLines.right.style.transform = `translateY(-50%) translateX(${spread}px)`;
}

function flashDamageVignette() {
    el.hud.classList.add('damaged');
    setTimeout(() => el.hud.classList.remove('damaged'), 260);
}

function triggerShake(intensity) {
    shakeAmount = intensity;
    shakeDecay = intensity;
}

// ----------------------------------------------------
// INPUT
// ----------------------------------------------------
function equipSlot(slot) {
    if (isDead) return;
    if (isReloading) {
        isReloading = false;
        el.reloadIndicator.style.display = 'none';
    }

    currentSlot = slot;
    setSlots(slot);

    toolGroup.visible = slot === 1;
    rifleGroup.visible = slot === 2;
    shotgunGroup.visible = slot === 3;
}

function beginReload() {
    if (isDead) return;
    const weapon = weapons[currentSlot];
    if (!weapon || weapon.type === 'melee') return;
    if (weapon.ammo >= weapon.magSize) return;
    if (weapon.reserveAmmo <= 0) return;
    if (isReloading) return;

    isReloading = true;
    reloadUntil = performance.now() + weapon.reloadTime * 1000;
    el.reloadIndicator.style.display = 'block';
    sound.reload();
}

function finishReload() {
    const weapon = weapons[currentSlot];
    if (!weapon || weapon.type === 'melee') {
        isReloading = false;
        el.reloadIndicator.style.display = 'none';
        return;
    }

    const needed = weapon.magSize - weapon.ammo;
    const load = Math.min(needed, weapon.reserveAmmo);
    weapon.ammo += load;
    weapon.reserveAmmo -= load;

    isReloading = false;
    el.reloadIndicator.style.display = 'none';
    updateHUD();
}

document.addEventListener('keydown', (event) => {
    if (isDead) return;

    if (event.code === 'KeyW') keys.w = true;
    if (event.code === 'KeyA') keys.a = true;
    if (event.code === 'KeyS') keys.s = true;
    if (event.code === 'KeyD') keys.d = true;
    if (event.code === 'Space') keys.space = true;
    if (event.code === 'ShiftLeft') keys.shift = true;

    if (event.code === 'Digit1') equipSlot(1);
    if (event.code === 'Digit2') equipSlot(2);
    if (event.code === 'Digit3') equipSlot(3);
    if (event.code === 'Equal') keys.equal = true;

    if (isLocked) {
        if (event.code === 'KeyQ') toggleBuildMode('wall');
        if (event.code === 'KeyE') toggleBuildMode('ramp');
        if (event.code === 'KeyC') toggleBuildMode('floor');
    }

    if (event.code === 'KeyR') beginReload();
});

document.addEventListener('keyup', (event) => {
    if (event.code === 'KeyW') keys.w = false;
    if (event.code === 'KeyA') keys.a = false;
    if (event.code === 'KeyS') keys.s = false;
    if (event.code === 'KeyD') keys.d = false;
    if (event.code === 'Space') keys.space = false;
    if (event.code === 'ShiftLeft') keys.shift = false;
    if (event.code === 'Equal') keys.equal = false;
});

el.startScreen.addEventListener('click', () => {
    sound.init();
    document.body.requestPointerLock();
});

document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === document.body && !isDead) {
        isLocked = true;
        el.startScreen.style.display = 'none';
        el.hud.style.display = 'block';
    } else {
        isLocked = false;
        if (!isDead) {
            el.startScreen.style.display = 'flex';
            el.hud.style.display = 'none';
        }
    }
});

document.addEventListener('mousemove', (event) => {
    if (!isLocked || isDead) return;
    yaw -= event.movementX * 0.0021;
    pitch -= event.movementY * 0.0018;
    pitch = Math.max(-Math.PI / 3, Math.min(Math.PI / 3, pitch));
});

document.addEventListener('mousedown', (event) => {
    if (!isLocked || isDead) return;

    if (event.button === 0) {
        mouseLeftDown = true;
        if (buildMode) {
            placeBuild(buildMode);
            return;
        }

        const weapon = weapons[currentSlot];
        if (weapon && !weapon.auto) {
            tryAttack();
        }
    }

    if (event.button === 2) {
        isADS = true;
    }
});

document.addEventListener('mouseup', (event) => {
    if (event.button === 0) mouseLeftDown = false;
    if (event.button === 2) isADS = false;
});

document.addEventListener('contextmenu', (event) => event.preventDefault());

// ----------------------------------------------------
// COMBAT
// ----------------------------------------------------
function drawTracer(start, end, color = 0xffff00, lifetime = 50) {
    const material = new THREE.LineBasicMaterial({ color });
    const geometry = new THREE.BufferGeometry().setFromPoints([start, end]);
    const line = new THREE.Line(geometry, material);
    scene.add(line);
    setTimeout(() => {
        scene.remove(line);
        geometry.dispose();
        material.dispose();
    }, lifetime);
}

function getActiveWeapon() {
    return weapons[currentSlot];
}

function applyDamage(amount) {
    sound.damage();
    flashDamageVignette();
    triggerShake(0.16);

    let remaining = amount;
    if (shield > 0) {
        const shieldDamage = Math.min(shield, remaining);
        shield -= shieldDamage;
        remaining -= shieldDamage;
    }

    if (remaining > 0) {
        health -= remaining;
        if (health < 0) health = 0;
    }

    updateHUD();

    if (health <= 0 && !isDead) {
        gameOver();
    }
}

function enemyTakeDamage(enemy, damage, hitPoint) {
    enemy.health -= damage;
    enemy.mesh.material.color.set(0xffffff);
    setTimeout(() => {
        if (!enemy.dead) enemy.mesh.material.color.set(0xff3333);
    }, 80);

    triggerHitMarker();
    sound.hit();
    showDamageNumber(hitPoint, Math.round(damage), damage > 30);

    if (enemy.health <= 0 && !enemy.dead) {
        enemy.dead = true;
        enemy.state = 'dead';
        kills += 1;
        aliveCount -= 1;
        materials += 20;
        weapons[2].reserveAmmo += 20;
        weapons[3].reserveAmmo += 4;
        addKillFeedEntry(`You eliminated Enemy #${enemy.id}`);
        sound.kill();

        const idx = collidableObjects.indexOf(enemy.mesh);
        if (idx > -1) collidableObjects.splice(idx, 1);

        const startScale = enemy.mesh.scale.clone();
        const startTime = performance.now();
        const duration = 180;
        const shrink = () => {
            const t = (performance.now() - startTime) / duration;
            if (t >= 1) {
                scene.remove(enemy.mesh);
                return;
            }
            enemy.mesh.scale.copy(startScale.clone().multiplyScalar(1 - t));
            requestAnimationFrame(shrink);
        };
        shrink();

        updateHUD();

        if (aliveCount <= 0) {
            victory();
        }
    }
}

const projectileGravity = 30;
const projectileRaycaster = new THREE.Raycaster();

function getDamageWithFalloff(weapon, distance, headshot = false) {
    const falloffSpan = Math.max(weapon.falloffEnd - weapon.falloffStart, 0.001);
    const t = THREE.MathUtils.clamp((distance - weapon.falloffStart) / falloffSpan, 0, 1);
    const damageMultiplier = THREE.MathUtils.lerp(1, weapon.minDamageMultiplier, t);
    const headshotMultiplier = headshot ? weapon.headshotMultiplier : 1;
    return weapon.damage * damageMultiplier * headshotMultiplier;
}

function removeProjectile(index) {
    const projectile = activeProjectiles[index];
    if (!projectile) return;

    scene.remove(projectile.line);
    projectile.line.geometry.dispose();
    projectile.line.material.dispose();
    activeProjectiles.splice(index, 1);
}

function updateProjectileTrail(projectile) {
    const dir = projectile.velocity.clone().normalize();
    const tail = projectile.position.clone().sub(dir.multiplyScalar(projectile.weapon.tracerLength));
    const attr = projectile.line.geometry.attributes.position;
    attr.setXYZ(0, projectile.position.x, projectile.position.y, projectile.position.z);
    attr.setXYZ(1, tail.x, tail.y, tail.z);
    attr.needsUpdate = true;
}

function spawnProjectile(weapon, origin, direction) {
    const velocity = direction.clone().multiplyScalar(weapon.muzzleVelocity);
    const geometry = new THREE.BufferGeometry().setFromPoints([origin, origin]);
    const material = new THREE.LineBasicMaterial({ color: weapon.tracerColor });
    const line = new THREE.Line(geometry, material);
    scene.add(line);

    const projectile = {
        weapon,
        position: origin.clone(),
        velocity,
        distanceTraveled: 0,
        age: 0,
        line
    };
    updateProjectileTrail(projectile);
    activeProjectiles.push(projectile);
}

function updateProjectiles(delta) {
    for (let i = activeProjectiles.length - 1; i >= 0; i--) {
        const projectile = activeProjectiles[i];
        const weapon = projectile.weapon;

        projectile.age += delta;
        if (projectile.age > weapon.projectileLifetime || projectile.distanceTraveled >= weapon.range) {
            removeProjectile(i);
            continue;
        }

        projectile.velocity.y -= projectileGravity * weapon.gravityScale * delta;
        const dragScale = Math.max(0, 1 - weapon.drag * delta);
        projectile.velocity.multiplyScalar(dragScale);

        const previousPos = projectile.position.clone();
        const step = projectile.velocity.clone().multiplyScalar(delta);
        const stepDistance = step.length();
        if (stepDistance < 0.0001) {
            updateProjectileTrail(projectile);
            continue;
        }

        projectileRaycaster.set(previousPos, step.clone().normalize());
        projectileRaycaster.near = 0;
        projectileRaycaster.far = stepDistance;

        const hits = projectileRaycaster.intersectObjects(collidableObjects, false);
        if (hits.length > 0) {
            const hit = hits[0];
            const travelStep = previousPos.distanceTo(hit.point);
            projectile.distanceTraveled += travelStep;

            if (hit.object.userData && hit.object.userData.type === 'enemy') {
                const enemy = enemies.find((entry) => entry.mesh === hit.object && !entry.dead);
                if (enemy) {
                    const headshot = hit.point.y > enemy.mesh.position.y + 1.1;
                    const damage = getDamageWithFalloff(weapon, projectile.distanceTraveled, headshot);
                    enemyTakeDamage(enemy, damage, hit.point);
                }
            }

            removeProjectile(i);
            continue;
        }

        projectile.position.add(step);
        projectile.distanceTraveled += stepDistance;
        updateProjectileTrail(projectile);
    }
}

function fireWeapon(weapon) {
    if (weapon.type === 'melee') {
        if (isSwinging) return;
        isSwinging = true;
        swingProgress = 0;

        setTimeout(() => {
            const raycaster = new THREE.Raycaster();
            raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
            const hits = raycaster.intersectObjects(resourceHitboxes, false);
            if (hits.length > 0 && hits[0].distance <= weapon.range) {
                const obj = hits[0].object;
                if (obj.userData && obj.userData.parent) {
                    scene.remove(obj.userData.parent);
                }
                scene.remove(obj);
                const idx = collidableObjects.indexOf(obj);
                if (idx > -1) collidableObjects.splice(idx, 1);
                const ridx = resourceHitboxes.indexOf(obj);
                if (ridx > -1) resourceHitboxes.splice(ridx, 1);
                materials += obj.userData.resource === 'rock' ? 15 : 20;
                sound.mine();
                updateHUD();
            }
        }, 150);

        return;
    }

    if (isReloading) return;
    if (weapon.ammo <= 0) {
        beginReload();
        return;
    }

    weapon.ammo -= 1;
    updateHUD();

    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);

    let baseDir = raycaster.ray.direction.clone();
    const baseOrigin = new THREE.Vector3();
    if (currentSlot === 2) {
        rifleBarrel.getWorldPosition(baseOrigin);
        rifleMuzzle.intensity = 3;
        setTimeout(() => (rifleMuzzle.intensity = 0), 40);
    } else {
        sgBarrel.getWorldPosition(baseOrigin);
        sgMuzzle.intensity = 3;
        setTimeout(() => (sgMuzzle.intensity = 0), 50);
    }

    // Converge aiming ray with hit point so bullets go to crosshair
    const liveMeshes = enemies.filter((enemy) => !enemy.dead).map((enemy) => enemy.mesh);
    const aimHits = raycaster.intersectObjects([...collidableObjects, ...liveMeshes], false);
    let targetPoint;
    if (aimHits.length > 0) {
        targetPoint = aimHits[0].point;
    } else {
        const temp = new THREE.Vector3();
        targetPoint = raycaster.ray.at(150, temp); // default far point
    }
    baseDir = targetPoint.clone().sub(baseOrigin).normalize();

    const bloom = isADS ? weapon.adsBloom : weapon.bloom;

    if (weapon.type === 'projectile') {
        const dir = baseDir.clone();
        dir.x += (Math.random() - 0.5) * bloom;
        dir.y += (Math.random() - 0.5) * bloom;
        dir.z += (Math.random() - 0.5) * bloom;
        dir.normalize();
        spawnProjectile(weapon, baseOrigin, dir);
    } else if (weapon.type === 'projectile-multi') {
        for (let i = 0; i < weapon.pellets; i++) {
            const dir = baseDir.clone();
            dir.x += (Math.random() - 0.5) * bloom;
            dir.y += (Math.random() - 0.5) * bloom;
            dir.z += (Math.random() - 0.5) * bloom;
            dir.normalize();
            spawnProjectile(weapon, baseOrigin, dir);
        }
    }

    sound.shoot(currentSlot === 3 ? 'shotgun' : 'ar');
    triggerShake(currentSlot === 3 ? 0.08 : 0.03);
    crosshairSpread = Math.max(crosshairSpread, currentSlot === 3 ? 0.55 : 0.28);
    pitch += weapon.recoilPitch;
    pitch = Math.min(pitch, Math.PI / 3);

    if (weapon.ammo <= 0) {
        beginReload();
    }
}

function tryAttack() {
    if (isDead) return;

    const weapon = getActiveWeapon();
    if (!weapon) return;
    if (weapon.type === 'melee' && isSwinging) return;

    const now = performance.now();
    const cooldownMs = weapon.cooldown * 1000;
    if (now - weapon.lastShot < cooldownMs) return;

    weapon.lastShot = now;
    fireWeapon(weapon);
}

function enemyShoot(enemy) {
    const origin = enemy.mesh.position.clone().add(new THREE.Vector3(0, 1.2, 0));
    const target = player.position.clone().add(new THREE.Vector3(0, 1.4, 0));
    const dir = target.sub(origin).normalize();

    dir.x += (Math.random() - 0.5) * enemy.accuracy;
    dir.y += (Math.random() - 0.5) * enemy.accuracy;
    dir.z += (Math.random() - 0.5) * enemy.accuracy;
    dir.normalize();

    const end = origin.clone().add(dir.clone().multiplyScalar(80));
    drawTracer(origin, end, 0xff4444, 70);

    const playerCenter = player.position.clone().add(new THREE.Vector3(0, 1, 0));
    const toPoint = playerCenter.clone().sub(origin);
    const t = THREE.MathUtils.clamp(toPoint.dot(dir), 0, 80);
    const nearest = origin.clone().add(dir.clone().multiplyScalar(t));
    const distanceToLine = nearest.distanceTo(playerCenter);

    if (distanceToLine < 1.0) {
        applyDamage(enemy.damage);
        addKillFeedEntry(`Enemy #${enemy.id} hit you for ${enemy.damage}`);
    }
}

function updateEnemies(delta) {
    for (let i = 0; i < enemies.length; i++) {
        const enemy = enemies[i];
        if (enemy.dead) continue;

        const pos = enemy.mesh.position;
        const toPlayer = player.position.clone().sub(pos);
        const dist = toPlayer.length();
        const dir = toPlayer.normalize();

        if (dist < enemy.fleeRadius) enemy.state = 'flee';
        else if (dist < enemy.attackRadius) enemy.state = 'attack';
        else if (dist < enemy.alertRadius) enemy.state = 'chase';
        else enemy.state = 'patrol';

        if (enemy.state === 'patrol') {
            if (!enemy.patrolTarget || pos.distanceTo(enemy.patrolTarget) < 2) {
                enemy.patrolTarget = new THREE.Vector3(
                    pos.x + (Math.random() - 0.5) * 30,
                    1,
                    pos.z + (Math.random() - 0.5) * 30
                );
                enemy.patrolTarget.x = THREE.MathUtils.clamp(enemy.patrolTarget.x, -145, 145);
                enemy.patrolTarget.z = THREE.MathUtils.clamp(enemy.patrolTarget.z, -145, 145);
            }

            const patrolDir = enemy.patrolTarget.clone().sub(pos).normalize();
            pos.x += patrolDir.x * enemy.speed * 0.35 * delta;
            pos.z += patrolDir.z * enemy.speed * 0.35 * delta;
            enemy.mesh.rotation.y = Math.atan2(patrolDir.x, patrolDir.z);
        }

        if (enemy.state === 'chase') {
            pos.x += dir.x * enemy.speed * delta;
            pos.z += dir.z * enemy.speed * delta;
            enemy.mesh.rotation.y = Math.atan2(dir.x, dir.z);
        }

        if (enemy.state === 'attack') {
            enemy.mesh.rotation.y = Math.atan2(dir.x, dir.z);
            const strafe = new THREE.Vector3(-dir.z, 0, dir.x);
            const sign = Math.sin(performance.now() * 0.002 + i) > 0 ? 1 : -1;
            pos.x += strafe.x * enemy.speed * 0.35 * sign * delta;
            pos.z += strafe.z * enemy.speed * 0.35 * sign * delta;

            if (performance.now() - enemy.lastShot > enemy.fireRate * 1000) {
                enemy.lastShot = performance.now();
                enemyShoot(enemy);
            }
        }

        if (enemy.state === 'flee') {
            pos.x -= dir.x * enemy.speed * delta;
            pos.z -= dir.z * enemy.speed * delta;
            enemy.mesh.rotation.y = Math.atan2(-dir.x, -dir.z);
        }

        // Keep enemies inside map and storm-ish area
        const distFromCenter = new THREE.Vector2(pos.x, pos.z).length();
        if (distFromCenter > stormRadius - 8) {
            const toCenter = new THREE.Vector3(-pos.x, 0, -pos.z).normalize();
            pos.x += toCenter.x * enemy.speed * delta;
            pos.z += toCenter.z * enemy.speed * delta;
        }

        pos.x = THREE.MathUtils.clamp(pos.x, -152, 152);
        pos.z = THREE.MathUtils.clamp(pos.z, -152, 152);
        pos.y = 1;

        // Light separation
        for (let j = i + 1; j < enemies.length; j++) {
            const other = enemies[j];
            if (other.dead) continue;
            const d2 = pos.distanceTo(other.mesh.position);
            if (d2 < 1.6) {
                const repel = pos.clone().sub(other.mesh.position).normalize().multiplyScalar(delta * 2.2);
                pos.add(repel);
                other.mesh.position.sub(repel);
            }
        }
    }
}

// ----------------------------------------------------
// GAME FLOW
// ----------------------------------------------------
function gameOver() {
    isDead = true;
    for (let i = activeProjectiles.length - 1; i >= 0; i--) {
        removeProjectile(i);
    }
    document.exitPointerLock();
    el.hud.style.display = 'none';
    const survived = Math.floor((performance.now() - gameStartTime) / 1000);
    el.finalStats.innerText = `${kills} eliminations • ${formatTime(survived)} survived`;
    el.gameOver.style.display = 'flex';
}

function victory() {
    isDead = true;
    for (let i = activeProjectiles.length - 1; i >= 0; i--) {
        removeProjectile(i);
    }
    document.exitPointerLock();
    el.hud.style.display = 'none';
    const survived = Math.floor((performance.now() - gameStartTime) / 1000);
    el.victoryStats.innerText = `${kills} eliminations • ${formatTime(survived)} match time`;
    el.victory.style.display = 'flex';
}

// ----------------------------------------------------
// MOVEMENT / PHYSICS
// ----------------------------------------------------
const clock = new THREE.Clock();
const velocity = new THREE.Vector3();
let worldVelocity = new THREE.Vector3();
const inputDir = new THREE.Vector3();
let onGround = false;

function resolveHorizontalCollision(worldMove) {
    const hMoveLength = new THREE.Vector3(worldMove.x, 0, worldMove.z).length();
    if (hMoveLength <= 0.001) return;

    const hRayOrigin = player.position.clone().add(new THREE.Vector3(0, 1, 0));
    const hDir = new THREE.Vector3(worldMove.x, 0, worldMove.z).normalize();

    const hRaycaster = new THREE.Raycaster(hRayOrigin, hDir, 0, 0.65);
    const hits = hRaycaster.intersectObjects(collidableObjects, false);

    if (hits.length > 0 && hits[0].object !== ground) {
        player.position.x -= worldMove.x;
        player.position.z -= worldMove.z;
        worldVelocity.x = 0;
        worldVelocity.z = 0;
    }
}

function updateBuildPreview() {
    if (!buildMode || !buildPreview) return;

    const placement = computeBuildPlacement(buildMode);
    buildPreview.position.copy(placement.pos);
    buildPreview.rotation.set(0, placement.yRot, 0);
    if (buildMode === 'ramp') {
        buildPreview.rotation.set(0, placement.yRot, 0, 'YXZ');
        buildPreview.rotateX(-Math.PI / 4);
    }

    const blocked = materials < 10 || isBuildPlacementBlocked(placement.pos);
    buildPreview.material = blocked ? previewBadMaterial : previewGoodMaterial;
}

function updateMinimap() {
    const canvas = el.minimap;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const scale = w / 340;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(20, 35, 20, 0.85)';
    ctx.fillRect(0, 0, w, h);

    const centerX = w / 2;
    const centerY = h / 2;

    // Storm ring (world center at 0,0)
    ctx.beginPath();
    ctx.arc(centerX, centerY, stormRadius * scale, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 0, 255, 0.75)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = 'rgba(34,139,34,0.7)';
    for (let i = 0; i < treePositions.length; i++) {
        const p = treePositions[i];
        const x = centerX + p.x * scale;
        const y = centerY + p.z * scale;
        if (x > 0 && x < w && y > 0 && y < h) ctx.fillRect(x - 1, y - 1, 2, 2);
    }

    ctx.fillStyle = '#ffd700';
    for (let i = 0; i < buildPieces.length; i++) {
        const p = buildPieces[i].position;
        const x = centerX + p.x * scale;
        const y = centerY + p.z * scale;
        if (x > 0 && x < w && y > 0 && y < h) ctx.fillRect(x - 1, y - 1, 2, 2);
    }

    ctx.fillStyle = '#ff3333';
    for (let i = 0; i < enemies.length; i++) {
        const enemy = enemies[i];
        if (enemy.dead) continue;
        const x = centerX + enemy.mesh.position.x * scale;
        const y = centerY + enemy.mesh.position.z * scale;
        if (x > 0 && x < w && y > 0 && y < h) {
            ctx.beginPath();
            ctx.arc(x, y, 3, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    const px = centerX + player.position.x * scale;
    const py = centerY + player.position.z * scale;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-yaw + Math.PI);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(-4, 4);
    ctx.lineTo(4, 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

function updateCamera(delta) {
    adsFactor = THREE.MathUtils.lerp(adsFactor, isADS ? 1 : 0, delta * 12);
    
    // We can use worldVelocity here if we make it accessible, wait, worldVelocity is at module scope.
    let currentVelX = 0, currentVelZ = 0;
    try {
        currentVelX = worldVelocity.x;
        currentVelZ = worldVelocity.z;
    } catch(e) {}
    const moveAmount = Math.hypot(currentVelX, currentVelZ);
    const isSprinting = keys.shift && moveAmount > 10 && !isADS;
    const targetFov = isADS ? 46 : (isSprinting ? 85 : 75);
    
    camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, delta * 12);
    camera.updateProjectionMatrix();

    const hipPos = new THREE.Vector3(1.2, 0.5, 4.0);
    const adsPos = new THREE.Vector3(0.45, 0.2, 1.8);

    const desiredLocal = new THREE.Vector3().lerpVectors(hipPos, adsPos, adsFactor);

    const renderYaw = keys.equal ? yaw + Math.PI : yaw;
    const renderPitch = pitch;

    cameraRig.position.copy(player.position.clone().add(new THREE.Vector3(0, 1.85, 0))); // rig at head level
    cameraRig.rotation.y = renderYaw;
    cameraRig.rotation.x = renderPitch;

    // Camera collision pull-in
    const rigPos = cameraRig.position.clone();
    const desiredWorld = desiredLocal.clone().applyEuler(new THREE.Euler(renderPitch, renderYaw, 0, 'YXZ')).add(rigPos);
    const dir = desiredWorld.clone().sub(rigPos).normalize();
    const dist = desiredWorld.distanceTo(rigPos);
    const camRaycaster = new THREE.Raycaster(rigPos, dir, 0, dist);
    const camHits = camRaycaster.intersectObjects(collidableObjects, false).filter((hit) => hit.object !== ground);

    let collisionRatio = 1;
    if (camHits.length > 0) {
        collisionRatio = Math.max(0.1, (camHits[0].distance - 0.2) / dist);
    }

    camera.position.copy(desiredLocal.multiplyScalar(collisionRatio));

    if (shakeDecay > 0.001) {
        shakeDecay *= 1 - delta * 9;
        camera.position.x += (Math.random() - 0.5) * shakeDecay;
        camera.position.y += (Math.random() - 0.5) * shakeDecay;
    } else {
        shakeDecay = 0;
    }

    camera.rotation.set(0, 0, 0); // Looks straight out of the rig
}

function animate() {
    requestAnimationFrame(animate);

    const delta = Math.min(clock.getDelta(), 0.1);

    if (isLocked && !isDead) {
        if (isReloading && performance.now() >= reloadUntil) {
            finishReload();
        }

        const isCurrentlySprinting = keys.shift && !isADS;

        const right = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
        const forward = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);

        // Apply friction to world velocity
        worldVelocity.x -= worldVelocity.x * 8 * delta;
        worldVelocity.z -= worldVelocity.z * 8 * delta;
        velocity.y -= 38 * delta; // Gravity

        // Input relative to camera
        inputDir.z = Number(keys.w) - Number(keys.s);
        inputDir.x = Number(keys.d) - Number(keys.a);
        inputDir.normalize();

        const speedAcc = isCurrentlySprinting ? 45 : 28;
        const desiredMove = new THREE.Vector3();
        if (keys.w || keys.s) desiredMove.add(forward.clone().multiplyScalar(inputDir.z));
        if (keys.a || keys.d) desiredMove.add(right.clone().multiplyScalar(inputDir.x));
        desiredMove.normalize().multiplyScalar(speedAcc * delta);

        worldVelocity.x += desiredMove.x;
        worldVelocity.z += desiredMove.z;

        if (keys.space && onGround) {
            velocity.y = 14.5; // Stronger jump
            onGround = false;
            sound.jump();
        }

        const worldMove = new THREE.Vector3(worldVelocity.x * delta, 0, worldVelocity.z * delta);
        player.position.add(worldMove);

        resolveHorizontalCollision(worldMove);

        player.position.y += velocity.y * delta;
        const downRayLength = Math.max(1.6, Math.abs(velocity.y * delta * 2) + 0.6);
        const downRay = new THREE.Raycaster(player.position.clone().add(new THREE.Vector3(0, 0.6, 0)), new THREE.Vector3(0, -1, 0), 0, downRayLength);
        const floorHits = downRay.intersectObjects(collidableObjects, false);
        if (floorHits.length > 0 && velocity.y <= 0) {
            player.position.y = floorHits[0].point.y;
            velocity.y = 0;
            onGround = true;
        } else {
            onGround = false;
            if (player.position.y < -10) {
                player.position.y = 20;
                velocity.y = 0;
            }
        }

        const moveAmount = Math.hypot(worldVelocity.x, worldVelocity.z);
        
        function angleDiff(a, b) {
            let diff = a - b;
            while (diff < -Math.PI) diff += Math.PI * 2;
            while (diff > Math.PI) diff -= Math.PI * 2;
            return diff;
        }

        player.rotation.y = yaw;
        
        if (moveAmount > 1.0 && !isADS && !isSwinging && !buildMode) {
            const desiredYaw = Math.atan2(worldVelocity.x, worldVelocity.z) + Math.PI;
            const targetLegsYaw = angleDiff(desiredYaw, yaw);
            pelvisGroup.rotation.y += angleDiff(targetLegsYaw, pelvisGroup.rotation.y) * 10 * delta;
        } else {
            pelvisGroup.rotation.y += angleDiff(0, pelvisGroup.rotation.y) * 10 * delta;
        }
        
        torsoJoint.rotation.y = -pelvisGroup.rotation.y * 0.85;

        const time = clock.getElapsedTime();
        const isSprinting = keys.shift && moveAmount > 10 && !isADS;
        const animSpeed = isSprinting ? 22 : 15;
        
        let targetRightX = 0;
        let targetLeftX = 0;
        let targetLeftY = 0;
        let targetLeftZ = 0;
        let targetRightY = 0;

        let targetRightElbowX = 0;
        let targetLeftElbowX = 0;

        if (buildMode) {
            targetRightX = moveAmount > 1.1 && onGround ? Math.sin(time * animSpeed) * (isSprinting ? 0.6 : 0.4) : 0;
            targetLeftX = moveAmount > 1.1 && onGround ? Math.sin(time * animSpeed + Math.PI) * (isSprinting ? 0.6 : 0.4) : 0;
            targetRightElbowX = -0.5;
            targetLeftElbowX = -0.5;
        } else if (currentSlot === 1) {
            // Pickaxe
            targetRightX = moveAmount > 1.1 && onGround ? Math.sin(time * animSpeed) * (isSprinting ? 0.6 : 0.4) : 0;
            if (!isSwinging) {
                targetRightX += pitch * 0.5; 
                targetRightElbowX = -0.4;
            } else {
                swingProgress += delta * 3.5;
                if (swingProgress >= 1.0) {
                    isSwinging = false;
                    swingProgress = 0;
                    targetRightX += pitch * 0.5;
                    targetRightElbowX = -0.4;
                } else {
                    let swingX = 0;
                    let elbowBend = -0.4;
                    if (swingProgress < 0.2) {
                        swingX = (swingProgress / 0.2) * 1.0; 
                        elbowBend = -1.2;
                    } else if (swingProgress < 0.5) {
                        swingX = 1.0 - ((swingProgress - 0.2) / 0.3) * 2.2; 
                        elbowBend = -0.1;
                    } else {
                        swingX = -1.2 + ((swingProgress - 0.5) / 0.5) * 1.2;
                        elbowBend = -0.4;
                    }
                    targetRightX += pitch * 0.5 + swingX;
                    targetRightY = -Math.sin(swingProgress * Math.PI) * 0.5; 
                    targetRightElbowX = elbowBend;
                }
            }
            targetLeftX = moveAmount > 1.1 && onGround ? Math.sin(time * animSpeed + Math.PI) * (isSprinting ? 0.6 : 0.4) : 0;
            targetLeftElbowX = -0.4;
        } else {
            // Guns (slot 2 and 3)
            if (isSprinting && onGround) {
                targetRightX = pitch + Math.PI / 4 + Math.sin(time * animSpeed) * 0.15;
                targetLeftX = pitch + Math.PI / 3.5 + Math.sin(time * animSpeed) * 0.15;
                targetRightY = Math.PI / 6;
                targetLeftY = 0.6;
                targetLeftZ = 0.3;
                targetRightElbowX = -1.2;
                targetLeftElbowX = -1.2;
            } else {
                // Raise guns to eye level/shoulder accurately
                targetRightX = pitch + Math.PI / 2 - 0.15;
                targetRightY = 0.35;
                targetRightElbowX = -1.5;
                // Move left arm to support barrel of gun correctly
                targetLeftX = pitch + Math.PI / 2 - 0.1;
                targetLeftY = -0.55;
                targetLeftZ = -0.4;
                targetLeftElbowX = -1.1;
            }
        }

        if (moveAmount > 1.1 && onGround) {
            // Walking/running leg animation
            const legSwing = Math.sin(time * animSpeed);
            leftLeg.rotation.x = legSwing * (isSprinting ? 1.0 : 0.6);
            rightLeg.rotation.x = -legSwing * (isSprinting ? 1.0 : 0.6);

            leftKnee.rotation.x = Math.max(0, legSwing * (isSprinting ? 1.2 : 0.8));
            rightKnee.rotation.x = Math.max(0, -legSwing * (isSprinting ? 1.2 : 0.8));

            torsoJoint.rotation.x = isSprinting ? 0.2 : 0.05;
            
            // Add slight bobbing
            if ((currentSlot === 2 || currentSlot === 3) && !isSprinting) {
                targetRightX += Math.sin(time * animSpeed) * 0.05;
                targetLeftX += Math.sin(time * animSpeed) * 0.05;
                targetRightY = Math.sin(time * (animSpeed/2)) * 0.02;
            }

            stepAccumulator += delta * moveAmount;
            if (stepAccumulator > (isSprinting ? 1.6 : 1.2)) {
                stepAccumulator = 0;
                sound.footstep();
            }
        } else {
            // Idle leg & torso animation
            leftLeg.rotation.x = THREE.MathUtils.lerp(leftLeg.rotation.x, 0, delta * 12);
            rightLeg.rotation.x = THREE.MathUtils.lerp(rightLeg.rotation.x, 0, delta * 12);
            leftKnee.rotation.x = THREE.MathUtils.lerp(leftKnee.rotation.x, 0, delta * 12);
            rightKnee.rotation.x = THREE.MathUtils.lerp(rightKnee.rotation.x, 0, delta * 12);
            torsoJoint.rotation.x = THREE.MathUtils.lerp(torsoJoint.rotation.x, 0, delta * 12);
        }

        // Apply arm rotations regardless of movement
        let rightArmSpeed = (isSwinging && currentSlot === 1) ? 25 : 15;
        rightArm.rotation.x = THREE.MathUtils.lerp(rightArm.rotation.x, targetRightX, delta * rightArmSpeed);
        rightArm.rotation.y = THREE.MathUtils.lerp(rightArm.rotation.y, targetRightY, delta * rightArmSpeed);
        rightElbow.rotation.x = THREE.MathUtils.lerp(rightElbow.rotation.x, targetRightElbowX, delta * rightArmSpeed);
        
        leftArm.rotation.x = THREE.MathUtils.lerp(leftArm.rotation.x, targetLeftX, delta * 15);
        leftArm.rotation.y = THREE.MathUtils.lerp(leftArm.rotation.y, targetLeftY, delta * 15);
        leftArm.rotation.z = THREE.MathUtils.lerp(leftArm.rotation.z, targetLeftZ, delta * 15);
        leftElbow.rotation.x = THREE.MathUtils.lerp(leftElbow.rotation.x, targetLeftElbowX, delta * 15);

        if (mouseLeftDown && !buildMode) {
            const weapon = getActiveWeapon();
            if (weapon && weapon.auto) {
                tryAttack();
            }
        }

        updateProjectiles(delta);
        updateEnemies(delta);
        updateBuildPreview();

        stormRadius -= delta * 0.24;
        if (stormRadius < 12) stormRadius = 12;
        stormMesh.scale.set(stormRadius, 1, stormRadius);
        stormMesh.rotation.y += delta * 0.08;

        const playerDistFromCenter = new THREE.Vector2(player.position.x, player.position.z).length();
        if (playerDistFromCenter > stormRadius) {
            applyDamage(delta * 7);
        }

        updateCrosshair(delta);
        updateCamera(delta);
        updateMinimap();
    }

    renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

updateHUD();
setSlots(1);
animate();
