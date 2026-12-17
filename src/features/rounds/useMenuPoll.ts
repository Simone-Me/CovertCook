import { useQuery } from '@tanstack/react-query'
import { getMenuPoll } from '../../lib/rpc'

/** The optional vote of a shared menu (0126). */
export function useMenuPoll(roundId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['rounds', roundId, 'menu-poll'],
    enabled: !!roundId && enabled,
    queryFn: () => getMenuPoll(roundId as string),
    refetchInterval: 30_000,
  })
}
