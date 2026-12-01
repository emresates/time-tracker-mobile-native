import {
  Book, Briefcase, Brush, Code, Coffee, Dumbbell, Folder, GraduationCap, Heart, Home, Laptop, type LucideIcon,
  Megaphone, Music, PenLine, Plane, Rocket, ShoppingCart, Sprout, Users, Wallet,
} from 'lucide-react-native';

/** Icon identifiers stored in `icon` fields. Names are stable; icons are resolved at render time. */
export const entityIcons: Record<string, LucideIcon> = {
  folder: Folder, briefcase: Briefcase, code: Code, laptop: Laptop, book: Book, graduation: GraduationCap,
  dumbbell: Dumbbell, heart: Heart, home: Home, coffee: Coffee, music: Music, brush: Brush, pen: PenLine,
  wallet: Wallet, cart: ShoppingCart, plane: Plane, users: Users, rocket: Rocket, megaphone: Megaphone, sprout: Sprout,
};

