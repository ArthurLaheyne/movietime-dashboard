import PageMenu from '@/app/ui/PageMenu';
import UserActivity from '@/app/ui/UserActivity';

export default async function UserPage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  return (
    <main className="flex min-h-screen flex-col items-center px-4 py-10 md:p-24">
      <PageMenu />
      <UserActivity userId={decodeURIComponent(userId)} />
    </main>
  );
}
