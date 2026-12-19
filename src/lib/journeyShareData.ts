import type { Segment } from '../types/page';
import type { Translations } from './i18n';
import { intentFromJourney } from './shareModel';
import type { JourneyShareData, JourneyLegShareData, JourneyConnectionShareData } from './shareImageRenderer';

export function journeyShareData(segment: Segment, t: Translations): JourneyShareData | null {
  const meta = segment.journeyMeta;
  if (!meta) return null;
  const intent = intentFromJourney(meta);
  if (!intent) return null;
  const firstLeg = meta.legs[0];
  const lastLeg = meta.legs[meta.legs.length - 1];
  const legs: JourneyLegShareData[] = meta.legs.map((leg) => ({
    transportType: leg.transportType,
    line: leg.line,
    directionName: leg.directionName,
    originName: leg.originName,
    destName: leg.destName,
    departureTime: leg.departureTime,
    arrivalTime: leg.arrivalTime,
    durationMin: leg.durationMin,
  }));
  const connections: JourneyConnectionShareData[] | undefined = meta.connections?.map((c) => ({
    kind: c.kind,
    durationMin: c.durationMin,
    beforeLegIndex: c.beforeLegIndex,
  }));
  return {
    kind: 'journey',
    originLabel: meta.originLabel,
    destLabel: meta.destLabel,
    departureTime: meta.departureTime ?? firstLeg?.departureTime ?? 0,
    arrivalTime: meta.arrivalTime ?? lastLeg?.arrivalTime ?? 0,
    durationMin: meta.totalDurationMin,
    transfers: meta.transfers,
    legs,
    connections,
    labels: {
      duration: t.shareDuration ?? 'Duration {n} min',
      transfer: t.transfer ?? 'transfer',
      transfers: t.transfers ?? 'transfers',
      direct: t.direct ?? 'Direct',
      front: t.journeyPlatformFront ?? 'Front',
      middle: t.journeyPlatformMiddle ?? 'Middle',
      back: t.journeyPlatformBack ?? 'Back',
      walk: t.shareWalk ?? 'Walk {n} min',
      change: t.shareChange ?? 'Change {n} min',
      arrives: t.shareArrives ?? 'Arrives',
      andMore: t.shareAndMore ?? '+{n} more',
      towards: t.shareTowards ?? 'towards {dir}',
    },
  };
}
