export interface LaneInput {
  start: number;
  end: number;
}

/** Assigns overlapping timed items to lanes so they render side by side. */
export function layoutLanes<T extends LaneInput>(events: T[]): (T & { lane: number; lanes: number })[] {
  const sorted = [...events].sort((a, b) => a.start - b.start || b.end - a.end);
  const result: (T & { lane: number; lanes: number })[] = [];
  let group: typeof sorted = [];
  let groupEnd = -1;
  const flush = () => {
    const laneEnds: number[] = [];
    for (const item of group) {
      let lane = laneEnds.findIndex((end) => end <= item.start);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(item.end);
      } else {
        laneEnds[lane] = item.end;
      }
      result.push({ ...item, lane, lanes: 0 });
    }
    const lanes = laneEnds.length;
    for (let i = result.length - group.length; i < result.length; i++) result[i].lanes = lanes;
    group = [];
    groupEnd = -1;
  };
  for (const item of sorted) {
    if (item.start >= groupEnd && group.length) flush();
    group.push(item);
    groupEnd = Math.max(groupEnd, item.end);
  }
  if (group.length) flush();
  return result;
}
