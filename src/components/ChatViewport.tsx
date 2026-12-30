import { Box, Text, useBoxMetrics, useInput, type DOMElement } from 'ink';
import { useEffect, useRef, useState, type ReactNode } from 'react';

interface IChatViewport {
  children: ReactNode;
  /** Changing this value (for example on a new turn or a rollback) re-pins the view to the newest message. */
  followKey?: number | string;
}

const PAGE_OVERLAP = 1;

/**
 * Bounded, auto-following chat history viewport.
 *
 * Ink has no `position: sticky`; the sidebar stays on screen because the whole
 * app lives in a fixed-height layout (alternate screen), and only this
 * viewport scrolls. It auto-follows while pinned to the bottom; scrolling up
 * pauses following until the user returns to the bottom (End) or starts a new
 * turn.
 *
 * Keys: Up/Down one line, PageUp/PageDown one page, Home oldest, End newest.
 */
export default function ChatViewport({ children, followKey }: IChatViewport) {
  const containerRef = useRef<DOMElement>(null);
  const contentRef = useRef<DOMElement>(null);
  const sentinelRef = useRef<DOMElement>(null);
  // The container height comes from the parent column's flex layout. The
  // scroll viewport below gets an explicit row height instead of flexing:
  // that keeps the content wrapper at its natural height when indicator rows
  // appear/disappear or the terminal is resized.
  const container = useBoxMetrics(containerRef);
  const sentinel = useBoxMetrics(sentinelRef);

  // null means "pinned to the newest content"; a number is a manual top row.
  const [requestedOffset, setRequestedOffset] = useState<number | null>(null);

  // The zero-height sentinel sits after the last message, so its top offset is
  // the true content height even if Yoga reports a stale height for the content
  // wrapper under a height-constrained viewport.
  const contentHeight = sentinel.hasMeasured ? Math.max(0, sentinel.top) : 0;
  const containerHeight = Math.max(1, container.clientHeight);
  // Reserve both indicator rows whenever the history overflows. Keeping the
  // height fixed (rather than adding/removing rows as the user scrolls) keeps
  // maxOffset and page steps stable, so PageDown from PageUp returns to bottom.
  const scrollable = contentHeight > containerHeight;
  const viewportHeight = Math.max(1, containerHeight - (scrollable ? 2 : 0));
  const maxOffset = Math.max(0, contentHeight - viewportHeight);
  const offset =
    requestedOffset === null
      ? maxOffset
      : Math.max(0, Math.min(requestedOffset, maxOffset));
  const showUp = scrollable && offset > 0;
  const showDown = scrollable && offset < maxOffset;
  const pageSize = Math.max(1, viewportHeight - PAGE_OVERLAP);

  useEffect(() => {
    setRequestedOffset(null);
  }, [followKey]);

  useInput((_input, key) => {
    if (maxOffset <= 0) return;

    if (key.upArrow) {
      setRequestedOffset(Math.max(0, offset - 1));
      return;
    }
    if (key.downArrow) {
      const next = offset + 1;
      setRequestedOffset(next >= maxOffset ? null : next);
      return;
    }
    if (key.pageUp) {
      setRequestedOffset(Math.max(0, offset - pageSize));
      return;
    }
    if (key.pageDown) {
      const next = offset + pageSize;
      setRequestedOffset(next >= maxOffset ? null : next);
      return;
    }
    if (key.home) {
      setRequestedOffset(0);
      return;
    }
    if (key.end) {
      setRequestedOffset(null);
    }
  });

  return (
    <Box
      ref={containerRef}
      flexDirection="column"
      flexGrow={1}
      flexShrink={1}
      flexBasis={0}
      minHeight={0}
      overflow="hidden"
    >
      {scrollable && (
        <Text dimColor>{showUp ? '▲ older messages · PgUp' : ' '}</Text>
      )}
      <Box
        flexDirection="column"
        flexShrink={0}
        height={viewportHeight}
        overflow="hidden"
        contentOffsetY={offset}
      >
        <Box
          ref={contentRef}
          flexDirection="column"
          flexShrink={0}
          width="100%"
        >
          {children}
          <Box ref={sentinelRef} height={0} flexShrink={0} />
        </Box>
      </Box>
      {scrollable && (
        <Text dimColor>{showDown ? '▼ newer messages · PgDn' : ' '}</Text>
      )}
    </Box>
  );
}
