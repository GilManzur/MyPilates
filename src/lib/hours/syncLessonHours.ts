import type { HourEntry, Lesson } from '../../types'
import type { DataRepository } from '../data/types'
import { localDateKey } from '../dates'
import { hoursFromLesson } from '../money/calculations'

/** Copy the lesson's billed fields onto its confirmed hour entry. */
export function hourEntrySyncedToLesson(entry: HourEntry, lesson: Lesson): HourEntry {
  return {
    ...entry,
    studioId: lesson.studioId,
    date: localDateKey(lesson.startAt),
    hours: hoursFromLesson(lesson),
    isSwap: lesson.isSwap === true,
  }
}

/**
 * After a confirmed lesson is edited, keep the linked hour entry in step.
 * Unconfirmed lessons have no billed entry yet, so they are left alone.
 */
export async function syncConfirmedLessonHours(
  repo: DataRepository,
  uid: string,
  lesson: Lesson,
): Promise<void> {
  if (!lesson.hoursConfirmed) return
  const entries = await repo.listHourEntries(uid)
  const linked = entries.filter((entry) => entry.lessonId === lesson.id)
  await Promise.all(
    linked.map((entry) => repo.upsertHourEntry(uid, hourEntrySyncedToLesson(entry, lesson))),
  )
}

/**
 * Deleting a lesson's hour entry must allow confirming it again.
 * Manual entries have no lesson, so they only remove the row.
 */
export async function releaseLessonConfirmation(
  repo: DataRepository,
  uid: string,
  lessonId: string,
): Promise<void> {
  const lesson = await repo.getLesson(uid, lessonId)
  if (!lesson?.hoursConfirmed) return
  await repo.upsertLesson(uid, { ...lesson, hoursConfirmed: false })
}
