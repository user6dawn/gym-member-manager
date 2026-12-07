import { redirect } from 'next/navigation';
import { createServerClient } from '@/lib/supabase/server';
import AdminStatsContent from '@/components/admin-stats-content';
import { addDaysToDateKey, gymDateKey, gymDayStartIso } from '@/lib/gym-time';

type RecentUserRow = {
  created_at: string;
};

type RecentSubscriptionRow = {
  payment_date: string;
  session: string | null;
};

export default async function AdminStatsPage() {
  const supabase = createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/admin/login');

  const { data: role, error: roleError } = await supabase
    .from('user_roles')
    .select('role')
    .eq('id', user.id)
    .single();
  if (roleError || role?.role !== 'admin') redirect('/admin/dashboard');

  // Day boundaries follow the gym's calendar, not the server's UTC day.
  const todayDateOnly = gymDateKey();
  const range30StartDate = addDaysToDateKey(todayDateOnly, -30);
  const range180StartDate = addDaysToDateKey(todayDateOnly, -180);

  const { count: totalUsers } = await supabase
    .from('users')
    .select('*', { count: 'exact', head: true });

  const { count: totalSubscriptions } = await supabase
    .from('subscriptions')
    .select('*', { count: 'exact', head: true });

  // Active members, counted the same way as the dashboard: switched on and
  // holding at least one unexpired subscription. A member who renewed early
  // has two unexpired rows but counts once.
  const { data: switchedOnMembers } = await supabase
    .from('users')
    .select('id, subscriptions:subscriptions(expiration_date)')
    .eq('status', true);

  const activeMembers = (switchedOnMembers ?? []).filter((member) =>
    ((member.subscriptions ?? []) as Array<{ expiration_date: string }>).some(
      (subscription) => subscription.expiration_date.slice(0, 10) > todayDateOnly,
    ),
  ).length;

  const { count: newUsers } = await supabase
    .from('users')
    .select('*', { count: 'exact', head: true })
    .gte('created_at', gymDayStartIso(range30StartDate));

  const { count: newSubscriptions } = await supabase
    .from('subscriptions')
    .select('*', { count: 'exact', head: true })
    .gte('payment_date', range30StartDate);

  const { data: recentUsers } = await supabase
    .from('users')
    .select('created_at')
    .gte('created_at', gymDayStartIso(range180StartDate));

  const { data: recentSubscriptions } = await supabase
    .from('subscriptions')
    .select('payment_date, session')
    .gte('payment_date', range180StartDate);

  const aggregateByDate = (dates: string[] | null | undefined) => {
    const map = new Map<string, number>();

    dates?.forEach((value) => {
      // payment_date is already a calendar date; created_at is a timestamp
      // that is bucketed by the gym-local day it falls on.
      const key = value.length <= 10 ? value : gymDateKey(new Date(value));
      map.set(key, (map.get(key) ?? 0) + 1);
    });

    return Array.from(map.entries())
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([date, count]) => ({ date, count }));
  };

  const userGrowth = aggregateByDate(
    ((recentUsers ?? []) as RecentUserRow[]).map((userRow) => userRow.created_at),
  );

  const subscriptionGrowth = aggregateByDate(
    ((recentSubscriptions ?? []) as RecentSubscriptionRow[]).map(
      (subscriptionRow) => subscriptionRow.payment_date,
    ),
  );

  const sessionCounts = new Map<string, number>();

  ((recentSubscriptions ?? []) as RecentSubscriptionRow[]).forEach(({ session }) => {
    const key = session ?? 'Unknown';
    sessionCounts.set(key, (sessionCounts.get(key) ?? 0) + 1);
  });

  const sessionDistribution = Array.from(sessionCounts.entries()).map(
    ([name, value]) => ({ name, value }),
  );

  return (
    <div className="container mx-auto p-6">
      <div className="mb-6">
        <h1 className="text-3xl font-bold">Stats</h1>
        <p className="text-muted-foreground">
          Analytics and trends for users and subscriptions
        </p>
      </div>
      <AdminStatsContent
        totalUsers={totalUsers ?? 0}
        totalSubscriptions={totalSubscriptions ?? 0}
        activeMembers={activeMembers}
        newUsers={newUsers ?? 0}
        newSubscriptions={newSubscriptions ?? 0}
        userGrowth={userGrowth}
        subscriptionGrowth={subscriptionGrowth}
        sessionDistribution={sessionDistribution}
      />
    </div>
  );
}
