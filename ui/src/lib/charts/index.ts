// Small SVG chart kit (no app imports: moves to hub-kit with the theme package).
// Specs: 2px lines, <=24px columns with a rounded data end, hairline grid, labelled axes, the
// newest value labelled on the chart, hover/keyboard tooltips, text in text colours only.
export { TrendChart, type TrendPoint } from "./TrendChart";
export { Sankey, type SankeyLink, type SankeyNode } from "./Sankey";
export { UkMap, type MapPoint } from "./UkMap";
export { PeriodChart, type Period } from "./PeriodChart";
export { ChartTip, useWidth } from "./hooks";
export { axisFormatter, compact, niceTicks, type Unit } from "./scale";
export { TrendLine } from "./TrendLine";
