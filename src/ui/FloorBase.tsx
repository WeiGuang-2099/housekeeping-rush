/**
 * 平面图的底图：楼层名、走廊、电梯（最高那一段上写"电梯"）和服务间。主界面的平面图（FloorPlan.tsx）和结算页的轨迹图
 * （RouteMap.tsx）共用，画在各自的 SVG 里，位置都来自 floorGeometry.ts。返回 Fragment，不多一层元素：从 FloorPlan.tsx
 * 原样搬出来，主界面画出来的 HTML 和搬之前逐字相同。文字从语言包取。
 */

import { useText } from '../content';
import type { Box, FloorGeometry } from './floorGeometry';

export function FloorBase({ geometry }: { readonly geometry: FloorGeometry }) {
  const t = useText();
  const service = geometry.servicePoint;
  const liftLabel = tallest(geometry.lift);
  return (
    <>
      {geometry.floors.map((band) => (
        <g key={band.floor}>
          <text className="fp-floor" x={band.label.x} y={band.label.y}>
            {t.floorPlan.floor(band.floor)}
          </text>
          <line
            className="fp-corridor"
            x1={band.corridor.from.x}
            y1={band.corridor.from.y}
            x2={band.corridor.to.x}
            y2={band.corridor.to.y}
          />
        </g>
      ))}

      {geometry.lift.map((segment) => (
        <rect key={segment.y} className="fp-lift" x={segment.x} y={segment.y} width={segment.width} height={segment.height} rx={6} />
      ))}
      {liftLabel !== null && (
        <text className="fp-lift-label" x={liftLabel.x + liftLabel.width / 2} y={liftLabel.y + liftLabel.height / 2}>
          {t.floorPlan.lift}
        </text>
      )}
      <rect className="fp-service" x={service.x} y={service.y} width={service.width} height={service.height} rx={6} />
      <text className="fp-service-label" x={service.x + service.width / 2} y={service.y + service.height / 2}>
        {t.floorPlan.servicePoint}
      </text>
    </>
  );
}

/** 最高的一段电梯，"电梯"两个字写在它正中；一段都没有时为 null。 */
function tallest(segments: readonly Box[]): Box | null {
  return segments.reduce<Box | null>((best, segment) => (best === null || segment.height > best.height ? segment : best), null);
}
