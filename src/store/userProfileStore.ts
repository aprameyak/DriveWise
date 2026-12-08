import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { UserProfile } from '../types';

/**
 * Normalize a budget range so min never exceeds max. An inverted range
 * (e.g. a typo in onboarding) is swapped instead of being stored, which
 * would make downstream car filtering return zero matches.
 */
function normalizeBudgetRange(range: UserProfile['budgetRange']): UserProfile['budgetRange'] {
  if (range.min <= range.max) return range;
  return { min: range.max, max: range.min };
}

interface UserProfileState {
  profile: UserProfile | null;
  isOnboarded: boolean;
  setProfile: (profile: UserProfile) => void;
  updateProfile: (updates: Partial<UserProfile>) => void;
  setOnboarded: (onboarded: boolean) => void;
  clearProfile: () => void;
}

export const useUserProfileStore = create<UserProfileState>()(
  persist(
    (set, get) => ({
      profile: null,
      isOnboarded: false,

      setProfile: (profile: UserProfile) => {
        const safeProfile = {
          ...profile,
          budgetRange: normalizeBudgetRange(profile.budgetRange),
        };
        set({ profile: safeProfile, isOnboarded: true });
      },

      updateProfile: (updates: Partial<UserProfile>) => {
        const currentProfile = get().profile;
        if (currentProfile) {
          const updatedProfile = {
            ...currentProfile,
            ...updates,
            ...(updates.budgetRange
              ? { budgetRange: normalizeBudgetRange(updates.budgetRange) }
              : {}),
            updatedAt: new Date(),
          };
          set({ profile: updatedProfile });
        }
      },

      setOnboarded: (onboarded: boolean) => {
        set({ isOnboarded: onboarded });
      },

      clearProfile: () => {
        set({ profile: null, isOnboarded: false });
      },
    }),
    {
      name: 'user-profile-storage',
      storage: createJSONStorage(() => AsyncStorage),
    }
  )
);
