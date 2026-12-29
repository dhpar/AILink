import {
  createMarkdownDocument,
  createMarkdownLayout,
  MarkdownViewport,
  useMarkdownScroll,
} from "@kud/ink-markdown"
import { useState, useMemo } from "react"

interface IReader {
    source: string;
    width: number;
    maxHeight: number;
    /** Disabled by default so scroll keys never hijack chat typing. */
    scrollActive?: boolean;
}

function Reader ({ source, width, maxHeight, scrollActive = false }: IReader) {
  const [offset, setOffset] = useState(0)

  // Laying out once and passing `layout` skips the parse on every scroll frame.
  const layout = useMemo(
    () =>
      createMarkdownLayout(
        createMarkdownDocument(source), 
        source, 
        { width }
      ),
    [source, width],
  )
  const height = Math.max(
    1, 
    Math.min(
      layout.totalLines, 
      maxHeight
    )
  );

  useMarkdownScroll({
    totalLines: layout.totalLines,
    height,
    offset,
    onChange: setOffset,
    active: scrollActive,
  })

  return (
    <MarkdownViewport
      layout={layout}
      width={width}
      height={height}
      scrollOffset={offset} 
    />
  )
}

export default Reader;
