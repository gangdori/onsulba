// 기기 비율에 맞춰 계산한 기본 구도에서 확대·축소와 회전 범위를 정한다.
export function cameraLimits(view, distance, polar, azimuth) {
  const [near, far, tilt, turn] =
    view === 'overview' ? [0.74, 1.12, 0.23, 0.28] :
    view === 'foyer' ? [0.87, 1.12, 0.18, 0.25] :
    view.seatId ? [0.88, 1.32, 0.26, 0.43] :
    [0.86, 1.22, 0.28, 0.46];
  return {
    minDistance: distance * near,
    maxDistance: Math.min(85, distance * far),
    minPolarAngle: Math.max(0.42, polar - tilt),
    maxPolarAngle: Math.min(1.25, polar + tilt),
    minAzimuthAngle: azimuth - turn,
    maxAzimuthAngle: azimuth + turn,
  };
}
