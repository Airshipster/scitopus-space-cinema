export function catalogueWindow({total: total, columns: columns, rowHeight: rowHeight, gap: gap = 0, scrollOffset: scrollOffset = 0, viewportHeight: viewportHeight = 600, overscanRows: overscanRows = 4}) {
    columns = Math.max(1, Math.floor(columns));
    rowHeight = Math.max(1, rowHeight);
    const rows = Math.ceil(total / columns), step = rowHeight + gap;
    const first = Math.min(Math.max(0, rows - 1), Math.max(0, Math.floor(scrollOffset / step)));
    const startRow = Math.max(0, first - overscanRows), endRow = Math.min(rows, first + Math.ceil(viewportHeight / step) + overscanRows + 1);
    const start = startRow * columns, end = Math.min(total, endRow * columns), remaining = rows - endRow;
    return {
        start: start,
        end: end,
        columns: columns,
        rowHeight: rowHeight,
        gap: gap,
        top: startRow ? Math.max(0, startRow * step - gap) : 0,
        bottom: remaining ? Math.max(0, remaining * step - gap) : 0,
        total: total
    };
}