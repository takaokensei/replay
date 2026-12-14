import {
  Bookmark,
  Clock,
  Filter,
  Flame,
  Heart,
  Sparkles,
  Star,
  Trophy,
} from 'lucide-react';
import type { SmartListIconId } from '@/src/lib/smart-lists';

export function getSmartListIconComponent(icon: SmartListIconId) {
  switch (icon) {
    case 'star':
      return Star;
    case 'clock':
      return Clock;
    case 'flame':
      return Flame;
    case 'heart':
      return Heart;
    case 'filter':
      return Filter;
    case 'bookmark':
      return Bookmark;
    case 'trophy':
      return Trophy;
    case 'sparkles':
    default:
      return Sparkles;
  }
}
