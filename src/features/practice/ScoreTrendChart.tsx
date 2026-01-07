import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { golfMetrics } from "../../domain/golf/metrics";

const axisDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

function scoreDate(value: string) {
  return axisDate.format(new Date(value + "T00:00:00Z"));
}

export default function ScoreTrendChart({
  points,
}: {
  points: ReturnType<typeof golfMetrics>["trend"];
}) {
  return (
    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <LineChart
        data={points}
        margin={{ top: 10, right: 12, bottom: 2, left: 0 }}
        title="Strokes by round"
        accessibilityLayer
      >
        <CartesianGrid vertical={false} stroke="var(--line)" />
        <XAxis
          dataKey="date"
          tickFormatter={scoreDate}
          minTickGap={22}
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          tick={{ fill: "var(--muted)", fontSize: 12 }}
          padding={{ left: 8, right: 8 }}
        />
        <YAxis
          allowDecimals={false}
          domain={([min, max]) => [Math.max(0, min - 2), max + 2]}
          tickCount={5}
          width={34}
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          tick={{ fill: "var(--muted)", fontSize: 12 }}
        />
        <Tooltip
          isAnimationActive={false}
          itemSorter={(item) => (item.dataKey === "score" ? 0 : 1)}
          labelFormatter={(value) =>
            typeof value === "string" ? scoreDate(value) : ""
          }
          formatter={(value, name) => {
            if (typeof value !== "number") return "—";
            return name === "5-round average" ? value.toFixed(1) : value;
          }}
          contentStyle={{
            border: "1px solid var(--line)",
            borderRadius: 6,
            color: "var(--ink)",
            background: "var(--surface)",
            fontSize: "0.875rem",
          }}
        />
        <Line
          type="linear"
          dataKey="score"
          name="Round score"
          stroke="var(--brand)"
          strokeWidth={2}
          dot={{ r: 3, fill: "var(--brand)", stroke: "var(--surface)" }}
          activeDot={{ r: 5 }}
          isAnimationActive={false}
        />
        <Line
          type="linear"
          dataKey="movingMean"
          name="5-round average"
          stroke="var(--focus)"
          strokeWidth={2}
          strokeDasharray="5 4"
          dot={{ r: 2, strokeWidth: 1, fill: "var(--focus)" }}
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
