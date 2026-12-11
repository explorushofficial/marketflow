import { useEffect, useRef } from "react";
import * as echarts from "echarts";

interface ChartContainerProps {
  option: echarts.EChartsOption;
  height?: number;
  ariaLabel: string;
  textSummary: string;
}

export function ChartContainer({
  option,
  height = 300,
  ariaLabel,
  textSummary,
}: ChartContainerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const instance = echarts.init(el, undefined, { renderer: "canvas" });
    chartRef.current = instance;

    const observer = new ResizeObserver(() => {
      instance.resize();
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      instance.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    chartRef.current?.setOption(option, { notMerge: true });
  }, [option]);

  return (
    <div>
      <div
        ref={containerRef}
        role="img"
        aria-label={ariaLabel}
        style={{ height: `${height}px`, width: "100%" }}
      />
      <p className="mt-1.5 text-xs text-ink-muted">{textSummary}</p>
    </div>
  );
}
