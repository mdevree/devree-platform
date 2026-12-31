import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import Sidebar from "@/components/layout/Sidebar";
import Header from "@/components/layout/Header";
import CallNotification from "@/components/layout/CallNotification";
import FeedbackButton from "@/components/feedback/FeedbackButton";

export default async function AuthenticatedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();

  if (!session) {
    redirect("/login");
  }

  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <div className="min-w-0 md:ml-64 flex flex-1 flex-col print:ml-0">
        <Header showWorkday={!!session.user?.id && session.user.id === process.env.WEBPHONE_USER_ID} />
        <main className="flex-1 p-3 md:p-6">{children}</main>
      </div>
      <CallNotification />
      <FeedbackButton />
    </div>
  );
}
