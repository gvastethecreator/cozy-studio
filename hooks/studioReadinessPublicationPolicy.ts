export interface StudioReadinessPublicationPolicy {
  beginRefresh(): number;
  endRefresh(): boolean;
  shouldPublish(requestId: number): boolean;
}

export function createStudioReadinessPublicationPolicy(): StudioReadinessPublicationPolicy {
  let activeRefreshCount = 0;
  let latestRefreshRequestId = 0;

  return {
    beginRefresh() {
      activeRefreshCount += 1;
      latestRefreshRequestId += 1;
      return latestRefreshRequestId;
    },
    endRefresh() {
      activeRefreshCount = Math.max(0, activeRefreshCount - 1);
      return activeRefreshCount > 0;
    },
    shouldPublish(requestId: number) {
      return requestId === latestRefreshRequestId;
    },
  };
}
