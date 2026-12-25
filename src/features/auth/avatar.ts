export function getUserAvatarUrl(user: { name: string; image?: string | null }): string {
  return user.image ?? `https://api.dicebear.com/10.x/initials/svg?seed=${encodeURIComponent(user.name)}`;
}
