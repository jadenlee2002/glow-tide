// Test-only: emulated Quest 2 (Meta's IWER) so the headset flow can run on a desktop.
import { XRDevice, metaQuest2, NativePlane, XRRigidTransform, P_DEVICE } from 'iwer';
const dev = new XRDevice(metaQuest2);
dev.installRuntime({ forceInstall: true });
window.xrDevice = dev;
if (new URLSearchParams(location.search).has('planes')) {
  const pts = [[-2, -2], [2, -2], [2, 1], [-2, 1]].map(([x, z]) => new DOMPointReadOnly(x, 0, z));
  const floor = new NativePlane(new XRRigidTransform(), pts, 'floor');
  const couch = new NativePlane(new XRRigidTransform({ x: 0, y: 0.45, z: -1.6 }), [[-0.8, -0.35], [0.8, -0.35], [0.8, 0.35], [-0.8, 0.35]].map(([x, z]) => new DOMPointReadOnly(x, 0, z)), 'couch');
  dev[P_DEVICE].sem = { trackedPlanes: new Set([floor, couch]), trackedMeshes: new Set(), environmentCanvas: document.createElement('canvas'), render() {}, computeHitTestResults: () => [], computeDepthBuffer: () => null };
}
