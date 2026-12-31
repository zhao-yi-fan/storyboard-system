import { useEffect, useState } from "react";

import { type BillReport, getBills } from "../../api/cost";
import { Button } from "../ui/button";

function money(value?: number | null) {
  if (value === null || value === undefined) return "—";
  return "¥" + value.toFixed(value !== 0 && Math.abs(value) < 0.01 ? 6 : 2);
}
export function BillPanel() {
  const [month, setMonth] = useState(() =>
    new Date(Date.now() + 28800000).toISOString().slice(0, 7),
  );
  const [result, setResult] = useState<BillReport | null>();
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    if (month)
      void getBills(month)
        .then((data) => {
          if (active) setResult(data);
        })
        .catch(() => {
          if (active) setResult(null);
        });
    return () => {
      active = false;
    };
  }, [month, refresh]);
  const totals = result?.rows.reduce(
    (s, r) => {
      if (r.bill) {
        s.count++;
        s.theoretical += r.bill.theoretical;
        s.deduction += r.bill.deduction;
        s.paid += r.bill.paid;
      }
      return s;
    },
    { count: 0, theoretical: 0, deduction: 0, paid: 0 },
  );
  return (
    <section className="mt-5 space-y-2 border-t pt-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">火山账户对账</h3>
        <input
          aria-label="账期"
          type="month"
          value={month}
          onChange={(e) => {
            setResult(undefined);
            setMonth(e.target.value);
          }}
        />
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setResult(undefined);
            setRefresh((n) => n + 1);
          }}
        >
          刷新
        </Button>
      </div>
      <p>
        账户范围含其他项目，仅统计 Seedance 2.0 无视频输入和 Seedream 4.5
        消费项。按北京时间汇总，差额为账单理论成本减本站估算。
      </p>
      {!month ? (
        <p>请选择账期</p>
      ) : result === undefined ? (
        <p>正在读取账单…</p>
      ) : result === null ? (
        <p role="alert">账单读取失败，请刷新重试</p>
      ) : (
        <>
          {result.failed && <p role="alert">最近同步失败，保留上次结果，等待下次同步</p>}
          <p>{result.synced_at ? "上次同步 " + result.synced_at + " UTC" : "该月尚未同步"}</p>
          {totals?.count ? (
            <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted p-3 tabular-nums">
              <span>
                理论成本
                <br />
                {money(totals.theoretical)}
              </span>
              <span>
                资源抵扣折算
                <br />
                {money(totals.deduction)}
              </span>
              <span>
                实际支付
                <br />
                {money(totals.paid)}
              </span>
            </div>
          ) : (
            result.synced_at && <p>暂无匹配账单</p>
          )}
          {!!result.rows.length && (
            <div className="overflow-x-auto">
              <table className="w-full whitespace-nowrap text-right text-xs tabular-nums">
                <thead>
                  <tr>
                    {["日期", "模型", "本站估算", "理论成本", "抵扣折算", "实付", "差额"].map(
                      (h) => (
                        <th key={h} className="p-2">
                          {h}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((r) => (
                    <tr className="border-t" key={r.day + r.model}>
                      <td>{r.day.slice(5)}</td>
                      <td>{r.model.includes("seedream") ? "Seedream 4.5" : "Seedance 2.0"}</td>
                      {[
                        r.estimate,
                        r.bill?.theoretical,
                        r.bill?.deduction,
                        r.bill?.paid,
                        r.difference,
                      ].map((v, i) => (
                        <td className="p-2" key={i}>
                          {money(v)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p>
            — 表示缺少可比数据。抵扣按账单单价折算，独立退款未计入。未出账和跨日任务可能导致差异。
          </p>
        </>
      )}
    </section>
  );
}
