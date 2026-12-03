'use client'
/** Babble's pieces: the board, a tile, the rack and the wordmark. */
import React, { useMemo } from "react";
import { BONUS, BONUS_LABEL, POINTS, SIZE, rowsToMatrix, type Placement } from "../babble/logic";

type DragEv = React.DragEvent<HTMLElement>

export function Board({ boardRows, placements, highlight, undoPlacement, onCellDragOver, onCellDrop, onCellClick, cellSize = 36 }: {
  boardRows: string[]; placements: Placement[]; highlight: { row?: number; col?: number } | null
  undoPlacement: (r: number, c: number) => void; onCellDragOver: (e: DragEv, allow: boolean) => void
  onCellDrop: (r: number, c: number, e: DragEv) => void; onCellClick?: (r: number, c: number) => void; cellSize?: number
}) {
  const placedMap = useMemo(() => {
    const m = new Map<string, Placement>();
    placements.forEach(p => m.set(`${p.r},${p.c}`, p));
    return m;
  }, [placements]);

  const matrix = rowsToMatrix(boardRows);
  const gapPx = Math.max(1, Math.round(cellSize * 0.05));
  const padPx = Math.max(2, Math.round(cellSize * 0.05));
  const boardWidth = (cellSize * SIZE) + gapPx * (SIZE - 1) + padPx * 2;

  return (
    <div style={{
      display:"grid",
      gridTemplateColumns:`repeat(${SIZE}, ${cellSize}px)`,
      gridAutoRows:`${cellSize}px`,
      gap:gapPx,
      background:"#ccc",
      padding:padPx,
      borderRadius:8,
      width: boardWidth
    }}>
      {matrix.map((row, r) => row.map((cell, c) => {
        const key = `${r},${c}`;
        const placed = placedMap.get(key);
        const hasPlaced = !!placed;
        const letter = hasPlaced ? placed.letter : (cell === "." ? "" : cell);
        const bonus = BONUS[r][c];
        const occupied = !!letter;
        const bg = occupied ? "#fff" :
          bonus==="TW" ? "#ffebee" :
          bonus==="DW" ? "#e8f5e9" :
          bonus==="TL" ? "#e3f2fd" :
          bonus==="DL" ? "#fff3e0" : "#f5f5f5";

        const onDragOver = (e: DragEv) => onCellDragOver(e, !occupied);
        const onDrop = (e: DragEv) => onCellDrop(r, c, e);

        const isHighlight = highlight?.row === r || highlight?.col === c;

        return (
          <div
            key={key}
            onClick={() => (hasPlaced ? undoPlacement(r,c) : onCellClick?.(r, c))}
            onDragOver={onDragOver}
            onDrop={onDrop}
            title={bonus ? BONUS_LABEL[bonus] : ""}
            style={{
              width:cellSize, height:cellSize, display:"grid", placeItems:"center", cursor: occupied ? "default" : "pointer",
              background:bg, borderRadius:4, userSelect:"none",
              border: hasPlaced ? "2px solid #4caf50" : (isHighlight ? "2px dashed #90caf9" : "1px solid #ddd"),
              position:"relative"
            }}
          >
            {letter ? (
              <Tile
                ch={letter}
                draggable={hasPlaced}
                variant="wood"
                size={Math.round(cellSize * 0.9)}
                onDragStart={placed ? (e)=>{ e.dataTransfer.setData("text/babble-type","placement"); e.dataTransfer.setData("text/babble-rack-index", String(placed.rackIndex)); e.dataTransfer.setData("text/babble-r", String(placed.r)); e.dataTransfer.setData("text/babble-c", String(placed.c)); e.dataTransfer.effectAllowed="move"; } : undefined}
              />
            ) : (
              bonus && (
                <span style={{
                  fontSize: 9, fontWeight: 800, color: "#555",
                  position: "absolute", inset: 0,
                  display: "grid", placeItems: "center",
                  textAlign: "center", lineHeight: 1.1, padding: 2, opacity: .85
                }}>
                  {bonus}
                </span>
              )
            )}
          </div>
        );
      }))}
    </div>
  );
}

const BABBLE_WORD = ["B","A","B","B","L","E"];

export function Tile({ ch, draggable = false, onDragStart, size = 32, variant = "classic" }: {
  ch: string; draggable?: boolean; onDragStart?: (e: DragEv) => void; size?: number; variant?: "classic" | "wood"
}) {
  const letterFont = Math.round(size * 0.45);
  const pointFont = Math.round(size * 0.28);
  const radius = Math.max(6, Math.round(size * 0.2));
  const shadowY = Math.max(1, size * 0.04);
  const isWood = variant === "wood";
  return (
    <div
      draggable={draggable}
      onDragStart={onDragStart}
      style={{
        width:size, height:size, display:"grid", placeItems:"center",
        background: isWood ? "linear-gradient(135deg, #fbe3c5, #dfa665)" : "#fff",
        border: isWood ? "1px solid #c37b32" : "1px solid #bbb",
        borderRadius:radius,
        fontWeight:800, position:"relative",
        boxShadow: isWood ? `0 ${shadowY}px ${shadowY*2}px rgba(92,52,15,.25)` : `0 ${shadowY}px ${shadowY*2}px rgba(0,0,0,.2)`,
        fontSize: letterFont,
        color: isWood ? "#4f2b07" : "inherit",
        textShadow: isWood ? "0 1px 0 rgba(255,255,255,0.45)" : "none",
      }}
      title={`${ch} (${POINTS[ch]||0})`}
    >
      {ch}
      <span style={{ position:"absolute", right:4, bottom:2, fontSize:pointFont, opacity: isWood ? .9 : .75 }}>
        {POINTS[ch] || 0}
      </span>
    </div>
  );
}

export function BabbleWordmark({ size = 44, gap = 6, style = {}, ...rest }: { size?: number; gap?: number; style?: React.CSSProperties } & React.HTMLAttributes<HTMLDivElement>) {
  const rackStyle: React.CSSProperties = {
    display:"flex",
    alignItems:"flex-start",
    gap,
    flexWrap:"nowrap",
    padding:"8px 14px 18px",
    background:"linear-gradient(180deg, rgba(255,255,255,0.9), rgba(238,214,187,0.9))",
    border:"1px solid rgba(195,150,96,0.4)",
    borderRadius:18,
    boxShadow:"inset 0 1px 0 rgba(255,255,255,0.7), 0 3px 8px rgba(0,0,0,0.12)",
    position:"relative"
  };
  const baseStyle: React.CSSProperties = {
    position:"absolute",
    left:12,
    right:12,
    bottom:6,
    height:8,
    borderRadius:999,
    background:"linear-gradient(90deg, rgba(211,150,84,0.8), rgba(255,193,120,0.8))",
    boxShadow:"0 2px 4px rgba(0,0,0,0.18)"
  };
  return (
    <div {...rest} style={{ display:"inline-flex", ...style }}>
      <div style={rackStyle}>
        {BABBLE_WORD.map((letter, idx) => (
          <Tile key={`${letter}-${idx}`} ch={letter} size={size} variant="wood" />
        ))}
        <div style={baseStyle} aria-hidden="true" />
      </div>
    </div>
  );
}

export function Rack({ tiles, isUsedDisplayIndex, onDragStartTile, onDragOver, onDropAt, onShuffle, selected, onSelect }: {
  tiles: string[]; isUsedDisplayIndex: (i: number) => boolean
  onDragStartTile: (e: DragEv, displayIdx: number) => void; onDragOver: (e: DragEv) => void
  onDropAt: (displayPos: number, e: DragEv) => void; onShuffle: () => void
  /** Tap a tile, then tap a square: drag and drop doesn't work on phones. */
  selected?: number | null; onSelect?: (displayIdx: number) => void
}) {
  // Render N drop zones: before each tile + one at the end
  return (
    <div>
      <div style={{ display:"flex", gap:12, alignItems:"flex-start", flexWrap:"wrap" }}>
        <button
          onClick={onShuffle}
          style={{
            padding:"8px 14px",
            borderRadius:20,
            background:"linear-gradient(120deg, #ffe29f, #ffa99f)",
            border:"1px solid rgba(255,169,159,0.6)",
            boxShadow:"0 2px 4px rgba(0,0,0,.1)",
            fontWeight:600,
            letterSpacing:0.5
          }}
        >
          Shuffle
        </button>
        <div style={{
          position:"relative",
          padding:"12px 16px 26px",
          borderRadius:20,
          border:"1px solid rgba(141,110,63,0.4)",
          background:"linear-gradient(180deg, rgba(255,255,255,0.95), rgba(241,224,199,0.95))",
          boxShadow:"inset 0 1px 0 rgba(255,255,255,0.7), 0 4px 8px rgba(0,0,0,0.1)",
          flex:"1 1 auto",
          minWidth:220,
          overflow:"hidden"
        }}>
          <div style={{ display:"flex", gap:4, flexWrap:"nowrap", overflowX:"hidden" }}>
            {tiles.map((ch, displayIdx) => (
              <React.Fragment key={`tile-${displayIdx}`}>
                <RackDropSlot
                  index={displayIdx}
                  onDragOver={onDragOver}
                  onDropAt={onDropAt}
                />
                <button
                  draggable={!isUsedDisplayIndex(displayIdx)}
                  onDragStart={(e) => onDragStartTile(e, displayIdx)}
                  onClick={() => { if (!isUsedDisplayIndex(displayIdx)) onSelect?.(displayIdx) }}
                  style={{
                    width:38, height:38, padding:0,
                    border: isUsedDisplayIndex(displayIdx) ? "2px solid #4caf50" : selected === displayIdx ? "2px solid #1976d2" : "1px solid #ccc",
                    borderRadius:6, background:"transparent", cursor: isUsedDisplayIndex(displayIdx) ? "not-allowed" : "grab"
                  }}
                  title={`${ch} (${POINTS[ch]||0})`}
                >
                  <Tile ch={ch} variant="wood" />
                </button>
              </React.Fragment>
            ))}
            <RackDropSlot
              index={tiles.length}
              onDragOver={onDragOver}
              onDropAt={onDropAt}
            />
          </div>
          <div style={{
            position:"absolute",
            left:12,
            right:12,
            bottom:6,
            height:8,
            borderRadius:999,
            background:"linear-gradient(90deg, rgba(196,140,80,0.85), rgba(255,201,135,0.85))",
            boxShadow:"0 2px 4px rgba(0,0,0,0.18)"
          }} />
        </div>
      </div>
      <div style={{ fontSize: 12, opacity:.7, marginTop: 6 }}>
        Tip: drag tiles to reorder, or drag a placed tile back here to unplace it.
      </div>
    </div>
  );
}

function RackDropSlot({ index, onDragOver, onDropAt }: { index: number; onDragOver: (e: DragEv) => void; onDropAt: (i: number, e: DragEv) => void }) {
  return (
    <div
      onDragOver={onDragOver}
      onDrop={(e)=>onDropAt(index, e)}
      style={{
        width: 10, height: 40, borderRadius: 2,
        background:"transparent"
      }}
    />
  );
}
