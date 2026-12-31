import { Camera, Images, Smartphone, Clapperboard, MessagesSquare, Briefcase, Users, Frame, Mail, Podcast, CalendarDays, LayoutDashboard, Sparkles, KanbanSquare, BarChart3, Handshake, Wallet, Target, FileText } from "lucide-react";
const MAP: Record<string, typeof Camera> = {
  "Instagram Post": Camera, "Instagram Carousel": Images, "Instagram Story": Smartphone, "YouTube Short": Clapperboard, "X Thread": MessagesSquare, "LinkedIn": Briefcase, "Facebook": Users, "Posters": Frame, "Newsletter": Mail, "Podcast": Podcast, "Calendar": CalendarDays,
  Overview: LayoutDashboard, Accounts: Users, Studio: Sparkles, Videos: Clapperboard, Pipeline: KanbanSquare, Analytics: BarChart3, Brands: Handshake, Money: Wallet, Goals: Target,
};
export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const I = MAP[name] ?? FileText;
  return <I size={size} aria-hidden="true" />;
}
