import { useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Ellipse, Polygon } from 'react-native-svg';

type Point = [number, number, number];
type Face = { points: Point[]; fill: string };
const radians = Math.PI / 180;
const defaultView = { yaw: 0.52, elevation: 0.6 };

function rectangle(x: number, y: number, width: number, height: number, z: number, fill: string): Face {
  return { fill, points: [[x, y, z], [x + width, y, z], [x + width, y + height, z], [x, y + height, z]] };
}

const panelFaces: Face[] = [
  rectangle(-1.24, -0.74, 2.48, 1.48, -0.045, '#525e6b'),
  rectangle(-1.24, -0.74, 2.48, 1.48, 0.045, '#a0acba'),
  rectangle(-1.18, -0.68, 2.36, 1.36, 0.05, '#152336'),
  rectangle(-0.21, 0.71, 0.42, 0.42, 0.055, '#687381'),
  rectangle(-0.023, 0.72, 0.046, 0.40, 0.14, '#171a20'),
  rectangle(-0.20, 0.896, 0.40, 0.046, 0.14, '#171a20'),
];
for (let row = 0; row < 4; row++) {
  for (let column = 0; column < 6; column++) {
    panelFaces.push(rectangle(-1.15 + column * 0.385, -0.65 + row * 0.33, 0.365, 0.31,
      0.055, (row + column) % 2 ? '#214c7b' : '#285783'));
  }
}
for (const x of [-0.16, 0.05]) {
  for (const y of [0.76, 0.97]) panelFaces.push(rectangle(x, y, 0.11, 0.11, 0.075, '#d4a66c'));
}

export function PanelOrientation({ pan, tilt, demo }: { pan?: number; tilt?: number; demo: boolean }) {
  const [view, setView] = useState(defaultView);
  const [{ panHandlers, resetView }] = useState(() => {
    let currentView = defaultView;
    let dragStart = defaultView;
    const updateView = (nextView: typeof defaultView) => {
      currentView = nextView;
      setView(nextView);
    };
    const gesture = PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dx, dy }) => Math.abs(dx) > 5 && Math.abs(dx) > Math.abs(dy),
      onPanResponderGrant: () => { dragStart = currentView; },
      onPanResponderMove: (_, { dx, dy }) => updateView({
        yaw: dragStart.yaw + dx * 0.012,
        elevation: Math.min(1.25, Math.max(0.18, dragStart.elevation + dy * 0.008)),
      }),
    });
    return { panHandlers: gesture.panHandlers, resetView: () => updateView(defaultView) };
  });
  const live = pan !== undefined && tilt !== undefined;
  const tiltRotation = ((tilt ?? 56) - 126) * radians;
  const yaw = ((pan ?? 90) - 90) * radians;
  const estimatedTilt = Math.round(Math.acos(Math.abs(Math.sin(tiltRotation))) / radians);
  const faces = panelFaces.map(({ points, fill }) => {
    const projected = points.map(([x, y, z]) => {
      const height = y * Math.cos(tiltRotation) - z * Math.sin(tiltRotation) + 0.65;
      const depth = y * Math.sin(tiltRotation) + z * Math.cos(tiltRotation);
      const a = yaw - view.yaw;
      const px = x * Math.cos(a) + depth * Math.sin(a);
      const pz = -x * Math.sin(a) + depth * Math.cos(a);
      return [160 + px * 65, 122 - (height * Math.cos(view.elevation) - pz * Math.sin(view.elevation)) * 65,
        height * Math.sin(view.elevation) + pz * Math.cos(view.elevation)];
    });
    return {
      fill,
      points: projected.map(([x, y]) => `${x},${y}`).join(' '),
      depth: projected.reduce((sum, point) => sum + point[2], 0) / projected.length,
    };
  });

  return (
    <View>
      <Text style={styles.title} accessibilityRole="header">Panel orientation</Text>
      <Text style={styles.caption}>{demo ? 'Simulated servo commands' : 'Commanded angles · physical tilt is estimated'}</Text>
      <View style={styles.viewport} {...(live ? panHandlers : {})}>
        {live ? (
          <Svg width="100%" height="174" viewBox="0 0 320 174" accessible={false}>
            <Ellipse cx={160} cy={141} rx={66} ry={15} fill="#171b22" />
            <Ellipse cx={160} cy={137} rx={40} ry={11} fill="#444e5c" />
            <Polygon points="151,136 151,83 169,83 169,136" fill="#566273" />
            {faces.sort((a, b) => a.depth - b.depth).map((face, index) => (
              <Polygon key={index} points={face.points} fill={face.fill} />
            ))}
          </Svg>
        ) : <Text style={styles.caption}>Waiting for servo angles</Text>}
      </View>
      {live && (
        <View style={styles.toolbar}>
          <Text style={styles.caption}>≈{estimatedTilt}° from horizontal · {tiltRotation <= 0 ? 'Faces sky' : 'Faces ground'}</Text>
          <Pressable onPress={resetView} accessibilityRole="button" style={styles.reset}>
            <Text style={styles.resetText}>Reset view</Text>
          </Pressable>
        </View>
      )}
      {live && <Text style={styles.caption}>Drag sideways to orbit</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  title: { color: '#fafafa', fontSize: 17, fontWeight: '600' },
  caption: { color: '#a1a1aa', fontSize: 12, flexShrink: 1 },
  viewport: { backgroundColor: '#09090b', borderRadius: 8, overflow: 'hidden', marginTop: 12, minHeight: 174, justifyContent: 'center', alignItems: 'center' },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  reset: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  resetText: { fontSize: 12, fontWeight: '600', color: '#93c5fd' },
});
