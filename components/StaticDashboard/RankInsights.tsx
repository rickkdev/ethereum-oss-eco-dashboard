import DashboardCard from "./DashboardCard";
import Data from "../../public/data.json";

const RankInsights = () => {
  const listEvaluationStats = Data;
  const totalReposProcessed =
    parseInt(listEvaluationStats.totalReposProcessed.$numberLong) ?? 0;

  const totalCommitsAnalyzed =
    parseInt(listEvaluationStats.totalCommits.$numberLong) ?? 0;
  const totalUsersAnalyzed =
    parseInt(listEvaluationStats.totalUsersProcessed.$numberLong) ?? 0;
  return (
    <section className="pt-3">
      <div className="mb-4 flex items-end justify-between border-b border-emerald-200 pb-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-700">Dataset overview</p>
          <h2 className="mt-1 text-xl font-semibold tracking-tight text-emerald-950">Ethereum ecosystem at a glance</h2>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5">
        <DashboardCard
          leadText="Tracked in the entire dataset"
          metricName="Total Users"
          leads={totalUsersAnalyzed.toString()}
          iconType="Users"
        />

        <DashboardCard
          leadText="Tracked in the entire dataset"
          metricName="Total Repos"
          leads={totalReposProcessed.toString()}
          iconType="Repository"
        />
        <DashboardCard
          leadText="Tracked in the entire dataset"
          metricName="Total Commits"
          leads={totalCommitsAnalyzed.toString()}
          iconType="Commit"
        />
      </div>
    </section>
  );
};
export default RankInsights;
