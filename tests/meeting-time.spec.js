import { expect, test } from "@playwright/test";
import { APP_URL, openApp, setMeetingParameters } from "./helpers/app-fixtures.js";

const POPULATED_URL = `${APP_URL}#/utc/paris_fr/ottawa_ca`;

test.describe("Meeting date and wall-time behavior", () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page, { url: POPULATED_URL });
  });

  test("the wall-time fixture matrix matches in every browser engine", async ({
    page,
  }) => {
    const cases = [
      {
        zone: "America/Toronto",
        date: "2026-03-08",
        time: "02:30",
        expected: { status: "nonexistent", instants: [], offsets: [] },
      },
      {
        zone: "America/Toronto",
        date: "2026-03-08",
        time: "03:30",
        expected: {
          status: "valid",
          instants: ["2026-03-08T07:30:00.000Z"],
          offsets: [-14400],
        },
      },
      {
        zone: "America/Toronto",
        date: "2026-11-01",
        time: "01:30",
        expected: {
          status: "ambiguous",
          instants: [
            "2026-11-01T05:30:00.000Z",
            "2026-11-01T06:30:00.000Z",
          ],
          offsets: [-14400, -18000],
        },
      },
      {
        zone: "Europe/Paris",
        date: "2026-03-29",
        time: "02:30",
        expected: { status: "nonexistent", instants: [], offsets: [] },
      },
      {
        zone: "Europe/Paris",
        date: "2026-10-25",
        time: "02:30",
        expected: {
          status: "ambiguous",
          instants: [
            "2026-10-25T00:30:00.000Z",
            "2026-10-25T01:30:00.000Z",
          ],
          offsets: [7200, 3600],
        },
      },
      {
        zone: "Australia/Sydney",
        date: "2026-04-05",
        time: "02:30",
        expected: {
          status: "ambiguous",
          instants: [
            "2026-04-04T15:30:00.000Z",
            "2026-04-04T16:30:00.000Z",
          ],
          offsets: [39600, 36000],
        },
      },
      {
        zone: "Australia/Sydney",
        date: "2026-10-04",
        time: "02:30",
        expected: { status: "nonexistent", instants: [], offsets: [] },
      },
      {
        zone: "Australia/Lord_Howe",
        date: "2026-04-05",
        time: "01:45",
        expected: {
          status: "ambiguous",
          instants: [
            "2026-04-04T14:45:00.000Z",
            "2026-04-04T15:15:00.000Z",
          ],
          offsets: [39600, 37800],
        },
      },
      {
        zone: "Asia/Kathmandu",
        date: "2026-07-15",
        time: "12:30",
        expected: {
          status: "valid",
          instants: ["2026-07-15T06:45:00.000Z"],
          offsets: [20700],
        },
      },
    ];

    const actual = await page.evaluate((fixtures) => {
      const helpers = requireMeetingTime();
      return fixtures.map(({ zone, date, time }) => {
        const result = helpers.resolveWallTime(date, time, zone);
        const choices =
          result.status === "valid"
            ? [result]
            : result.status === "ambiguous"
              ? result.choices
              : [];
        return {
          status: result.status,
          instants: choices.map((choice) =>
            new Date(choice.instantMs).toISOString(),
          ),
          offsets: choices.map((choice) => choice.offsetSeconds),
        };
      });
    }, cases);

    expect(actual).toEqual(cases.map(({ expected }) => expected));
  });

  test("a nonexistent spring-forward time is retained and explained", async ({
    page,
  }) => {
    await setMeetingParameters(page, {
      date: "2026-03-08",
      time: "02:30",
      length: 60,
    });

    await expect(page.locator("#timeInput")).toHaveValue("02:30");
    await expect(page.locator("#meetingTimeError")).toBeVisible();
    await expect(page.locator("#meetingTimeError")).toContainText(
      "02:30 does not exist on 2026-03-08 in America/Toronto",
    );
    await expect(page.locator("#timeInput")).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#foldChoice")).toBeHidden();
    await expect(page.locator("#suggestionsContainer")).toContainText("Option A");
    await expect(page.locator("#suggestionsContainer")).not.toContainText(
      "organizer's chosen time",
    );
    await expect(page.locator("#markdownOutput")).not.toHaveValue(
      /organizer's chosen time/,
    );

    await setMeetingParameters(page, { time: "03:30" });

    await expect(page.locator("#meetingTimeError")).toBeHidden();
    await expect(page.locator("#timeInput")).not.toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#suggestionsContainer")).toContainText(
      "organizer's chosen time",
    );
    await expect(page.locator("#suggestionsContainer")).toContainText(
      "Start: 2026-03-08 07:30 UTC",
    );
    await expect(page.locator("#suggestionsContainer")).toContainText(
      "2026-03-08 03:30-04:30 (UTC−04:00)",
    );
  });

  test("a fall-back fold requires choosing an occurrence and updates the result", async ({
    page,
  }) => {
    await setMeetingParameters(page, {
      date: "2026-11-01",
      time: "01:30",
      length: 60,
    });

    await expect(page.locator("#foldChoice")).toBeVisible();
    await expect(page.locator("input[name='foldOccurrence']")).toHaveCount(2);
    await expect(page.locator("#foldChoiceOptions")).toContainText(
      "Earlier occurrence: 2026-11-01 05:30 UTC (UTC−04:00)",
    );
    await expect(page.locator("#foldChoiceOptions")).toContainText(
      "Later occurrence: 2026-11-01 06:30 UTC (UTC−05:00)",
    );
    await expect(page.locator("#meetingTimeError")).toContainText(
      "This local time occurs twice",
    );
    await expect(page.locator("#timeInput")).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#suggestionsContainer")).not.toContainText(
      "organizer's chosen time",
    );

    const earlier = page.locator("#foldOccurrence0");
    await earlier.check();

    await expect(earlier).toBeChecked();
    await expect(page.locator("#meetingTimeError")).toBeHidden();
    await expect(page.locator("#timeInput")).not.toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#suggestionsContainer")).toContainText(
      "2026-11-01 01:30-01:30 (UTC−04:00 → UTC−05:00)",
    );
    await expect(page.locator("#markdownOutput")).toHaveValue(
      /Option C \(organizer's chosen time\)\*\*: 2026-11-01 05:30 UTC/,
    );

    await page.locator("#foldOccurrence1").check();

    await expect(page.locator("#foldOccurrence1")).toBeChecked();
    await expect(page.locator("#suggestionsContainer")).toContainText(
      "2026-11-01 01:30-02:30 (UTC−05:00)",
    );
    await expect(page.locator("#markdownOutput")).toHaveValue(
      /Option C \(organizer's chosen time\)\*\*: 2026-11-01 06:30 UTC/,
    );
  });

  test("reference timezone and date labels update and drive conversion", async ({
    page,
  }) => {
    const timeLabel = page.locator("label[for='timeInput']");

    await expect(page.locator("#timeInputRow")).toBeHidden();
    await expect(timeLabel).toHaveText(
      "Proposed local time (America/Toronto, UTC−04:00)",
    );

    await setMeetingParameters(page, { date: "2026-12-15" });
    await expect(timeLabel).toHaveText(
      "Proposed local time (America/Toronto, UTC−05:00)",
    );

    await page.locator("#referenceZoneInput").selectOption("Asia/Kathmandu");
    await expect(timeLabel).toHaveText(
      "Proposed local time (Asia/Kathmandu, UTC+05:45)",
    );

    await setMeetingParameters(page, {
      date: "2026-12-15",
      time: "12:30",
      length: 60,
    });

    await expect(page.locator("#timeEnabled")).toBeChecked();
    await expect(page.locator("#suggestionsContainer")).toContainText(
      "Meeting date: 2026-12-15 in Asia/Kathmandu.",
    );
    await expect(page.locator("#suggestionsContainer")).toContainText(
      "Start: 2026-12-15 06:45 UTC",
    );
    await expect(page.locator("#markdownOutput")).toHaveValue(
      /Meeting date: 2026-12-15 in Asia\/Kathmandu/,
    );
  });

  test("results show local dates and offsets for both sides of a date rollover", async ({
    page,
  }) => {
    await setMeetingParameters(page, {
      date: "2026-07-15",
      time: "19:00",
      length: 90,
    });

    await expect(page.locator("#suggestionsContainer")).toContainText(
      "2026-07-15 19:00-20:30 (UTC−04:00)",
    );
    await expect(page.locator("#suggestionsContainer")).toContainText(
      "2026-07-16 01:00-02:30 (UTC+02:00)",
    );
    await expect(page.locator("#markdownOutput")).toHaveValue(
      /Paris: 2026-07-16 01:00-02:30 \(1:00am-2:30am\) \(UTC\+02:00\)/,
    );
    await expect(page.locator("#markdownOutput")).toHaveValue(
      /Ottawa: 2026-07-15 19:00-20:30 \(7:00pm-8:30pm\) \(UTC−04:00\)/,
    );
  });

  test("automatic candidates cover the whole reference-zone day on a quarter-hour grid", async ({
    page,
  }) => {
    await page.locator("#referenceZoneInput").selectOption("Australia/Sydney");
    await setMeetingParameters(page, { date: "2026-07-15" });

    const candidates = await page.evaluate(() => {
      const settings = getMeetingSettingsForState(captureMeetingState());
      return getAutomaticCandidateInstants(settings).map((instantMs) => {
        const local = requireTimeZoneRules().localPartsAt(
          instantMs,
          settings.referenceZone,
        );
        return {
          date: `${local.year}-${String(local.month).padStart(2, "0")}-${String(local.day).padStart(2, "0")}`,
          time: `${String(local.hour).padStart(2, "0")}:${String(local.minute).padStart(2, "0")}`,
        };
      });
    });

    expect(candidates.length).toBe(96);
    expect(new Set(candidates.map(candidate => candidate.date))).toEqual(
      new Set(["2026-07-15"]),
    );
    expect(candidates[0].time).toBe("00:00");
    expect(candidates.at(-1).time).toBe("23:45");
  });

  test("the candidate grid handles DST and is independent of a proposed minute", async ({
    page,
  }) => {
    await setMeetingParameters(page, { date: "2026-03-08" });
    const spring = await page.evaluate(() => {
      const settings = getMeetingSettingsForState(captureMeetingState());
      return getAutomaticCandidateInstants(settings).map((instantMs) => {
        const local = requireTimeZoneRules().localPartsAt(
          instantMs,
          settings.referenceZone,
        );
        return `${String(local.hour).padStart(2, "0")}:${String(local.minute).padStart(2, "0")}`;
      });
    });
    expect(spring).toHaveLength(92);
    expect(spring.some(time => time.startsWith("02:"))).toBe(false);

    await setMeetingParameters(page, { date: "2026-11-01" });
    const fall = await page.evaluate(() => {
      const settings = getMeetingSettingsForState(captureMeetingState());
      return getAutomaticCandidateInstants(settings).map((instantMs) =>
        requireTimeZoneRules().localPartsAt(
          instantMs,
          settings.referenceZone,
        ),
      );
    });
    expect(fall).toHaveLength(100);
    expect(fall.filter(local => local.hour === 1)).toHaveLength(8);

    await setMeetingParameters(page, { date: "2026-07-15" });
    const withoutTime = await page.evaluate(() =>
      getAutomaticCandidateInstants(
        getMeetingSettingsForState(captureMeetingState()),
      ).length,
    );
    await setMeetingParameters(page, { time: "19:07" });
    const withTime = await page.evaluate(() =>
      getAutomaticCandidateInstants(
        getMeetingSettingsForState(captureMeetingState()),
      ).length,
    );
    expect(withTime).toBe(withoutTime);
  });

  test("clearing the required date shows an error instead of guessing one", async ({
    page,
  }) => {
    await setMeetingParameters(page, { date: "" });

    await expect(page.locator("#meetingTimeError")).toBeVisible();
    await expect(page.locator("#meetingTimeError")).toContainText(
      "Choose a valid meeting date.",
    );
    await expect(page.locator("#dateInput")).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#suggestionsContainer")).toContainText(
      "Choose a valid meeting date.",
    );
    await expect(page.locator("#markdownOutput")).toHaveValue("");
  });
});
