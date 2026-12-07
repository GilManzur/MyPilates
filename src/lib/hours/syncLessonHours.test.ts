import { beforeEach, describe, expect, it } from 'vitest'
import type { HourEntry, Lesson } from '../../types'
import { createLocalRepository } from '../data/localRepo'
import { totalHoursForStudio } from '../money/calculations'
import { releaseLessonConfirmation, syncConfirmedLessonHours } from './syncLessonHours'

class MemStorage {
  private map = new Map<string, string>()
  get length() {
    return this.map.size
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null
  }
  getItem(key: string) {
    return this.map.has(key) ? this.map.get(key)! : null
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value))
  }
  removeItem(key: string) {
    this.map.delete(key)
  }
  clear() {
    this.map.clear()
  }
}

globalThis.localStorage = new MemStorage() as unknown as Storage

const uid = 'yam'
const studioId = 'studio_1'
const yearMonth = '2026-11'

function lesson(over: Partial<Lesson> = {}): Lesson {
  return {
    id: 'lesson_23',
    studioId,
    title: 'שיעור פילאטיס',
    startAt: '2026-11-23T10:00:00',
    endAt: '2026-11-23T13:00:00',
    durationHours: 3,
    status: 'completed',
    hoursConfirmed: true,
    createdAt: '2026-11-01T10:00:00',
    ...over,
  }
}

function entry(over: Partial<HourEntry> = {}): HourEntry {
  return {
    id: 'hour_23',
    studioId,
    date: '2026-11-23',
    hours: 4,
    source: 'lesson',
    lessonId: 'lesson_23',
    createdAt: '2026-11-23T10:00:00',
    ...over,
  }
}

describe('confirmed lesson hours stay in sync', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('drops the month total by 1 when a confirmed 4h lesson is edited to 3h', async () => {
    const repo = createLocalRepository()
    await repo.upsertLesson(uid, lesson({ durationHours: 4, endAt: '2026-11-23T14:00:00' }))
    await repo.upsertHourEntry(uid, entry())
    await repo.upsertHourEntry(
      uid,
      entry({ id: 'hour_other', date: '2026-11-02', hours: 12, lessonId: 'lesson_other' }),
    )

    expect(totalHoursForStudio(await repo.listHourEntries(uid, yearMonth), studioId, yearMonth)).toBe(
      16,
    )

    await syncConfirmedLessonHours(repo, uid, lesson())

    const entries = await repo.listHourEntries(uid, yearMonth)
    expect(totalHoursForStudio(entries, studioId, yearMonth)).toBe(15)
    expect(entries.find((item) => item.id === 'hour_23')).toMatchObject({
      hours: 3,
      date: '2026-11-23',
      studioId,
      isSwap: false,
    })
    expect(entries.find((item) => item.id === 'hour_other')?.hours).toBe(12)
  })

  it('leaves billed hours untouched when the lesson was never confirmed', async () => {
    const repo = createLocalRepository()
    await repo.upsertHourEntry(uid, entry())

    await syncConfirmedLessonHours(repo, uid, lesson({ hoursConfirmed: false, durationHours: 3 }))

    const entries = await repo.listHourEntries(uid, yearMonth)
    expect(entries.find((item) => item.id === 'hour_23')?.hours).toBe(4)
    expect(totalHoursForStudio(entries, studioId, yearMonth)).toBe(4)
  })

  it('clears hoursConfirmed when the lesson hour entry is deleted', async () => {
    const repo = createLocalRepository()
    await repo.upsertLesson(uid, lesson())
    await repo.upsertHourEntry(uid, entry())
    await repo.upsertHourEntry(
      uid,
      entry({ id: 'hour_manual', lessonId: undefined, source: 'manual', hours: 12, date: '2026-11-02' }),
    )

    const listed = await repo.listHourEntries(uid)
    const target = listed.find((item) => item.id === 'hour_23')
    await repo.deleteHourEntry(uid, 'hour_23')
    if (target?.lessonId) await releaseLessonConfirmation(repo, uid, target.lessonId)

    const updated = await repo.getLesson(uid, 'lesson_23')
    expect(updated?.hoursConfirmed).toBe(false)
    const remaining = await repo.listHourEntries(uid, yearMonth)
    expect(remaining.map((item) => item.id)).toEqual(['hour_manual'])
    expect(totalHoursForStudio(remaining, studioId, yearMonth)).toBe(12)
  })

  it('does not unconfirm a lesson when a manual entry is deleted', async () => {
    const repo = createLocalRepository()
    await repo.upsertLesson(uid, lesson())
    const manual = entry({ id: 'hour_manual', lessonId: undefined, source: 'manual' })
    await repo.upsertHourEntry(uid, manual)

    if (manual.lessonId) await releaseLessonConfirmation(repo, uid, manual.lessonId)

    expect((await repo.getLesson(uid, 'lesson_23'))?.hoursConfirmed).toBe(true)
  })
})
