// /log asks its own question, so an earlier /edit, /delete or settings prompt
// must stop waiting: those are routed first and would take the answer.
import { describe, test, expect } from "bun:test"
import type { Context } from "grammy"
import { createTestDb } from "../../db/test-helpers"
import { UsersRepository } from "../../db/repositories/users"
import { FoodLogsRepository } from "../../db/repositories/food-logs"
import { ConversationsRepository } from "../../db/repositories/conversations"
import type { LogFlow } from "../conversations/log-flow"

process.env.TELEGRAM_BOT_TOKEN ||= "test"
const { createLogCommand } = await import("./log")
const { createEditCommand, hasEditState } = await import("./edit")
const { createDeleteCommand, hasDeleteState } = await import("./delete")
const { createSettingsCallbackHandler, hasPendingSettings } = await import("./settings")

function setup(userId: number) {
  const db = createTestDb()
  const users = new UsersRepository(db)
  users.upsert(userId, "maria")
  const foodLogs = new FoodLogsRepository(db)
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date())
  foodLogs.create(userId, userId, today, [{ description: "Adobo", calories: 420 }] as never)

  const ctx = (text: string, data?: string) =>
    ({
      from: { id: userId, first_name: "Maria" },
      chat: { id: userId, type: "private" },
      message: { message_id: 1, text },
      callbackQuery: data ? { data } : undefined,
      reply: async () => {},
      editMessageText: async () => {},
      answerCallbackQuery: async () => true,
    }) as unknown as Context

  const logFlow = {
    start: async () => ({ message: "What did you eat?", action: "prompt" }),
    startWithFood: async () => ({ message: "How much?", action: "prompt" }),
  } as unknown as LogFlow
  const log = createLogCommand(logFlow, new ConversationsRepository(db), users)
  return { users, foodLogs, ctx, log }
}

describe.each(["/log", "/log rice"])("%s stops earlier questions waiting", (command) => {
  test("/edit", async () => {
    const userId = command === "/log" ? 8101 : 8102
    const { users, foodLogs, ctx, log } = setup(userId)
    await createEditCommand(foodLogs, users)(ctx("/edit"))
    expect(hasEditState(userId)).toBe(true)

    await log(ctx(command))

    expect(hasEditState(userId)).toBe(false)
  })

  test("/delete", async () => {
    const userId = command === "/log" ? 8201 : 8202
    const { users, foodLogs, ctx, log } = setup(userId)
    await createDeleteCommand(foodLogs, users)(ctx("/delete"))
    expect(hasDeleteState(userId)).toBe(true)

    await log(ctx(command))

    expect(hasDeleteState(userId)).toBe(false)
  })

  test("a settings prompt", async () => {
    const userId = command === "/log" ? 8301 : 8302
    const { users, ctx, log } = setup(userId)
    await createSettingsCallbackHandler(users, {} as never)(ctx("", "settings:goal"))
    expect(hasPendingSettings(userId)).toBe(true)

    await log(ctx(command))

    expect(hasPendingSettings(userId)).toBe(false)
  })
})
