"""Schedules: their recurrence, their stores, whose they are, a run, and the routes; emails to a list."""

import datetime
import json
import tempfile
import threading
import unittest
from dataclasses import replace

from bi_components import (Artifact, ArtifactAccess, Caller, DestinationAccess, FileSystemScheduleStore, Level, MemoryArtifactStore, MemoryDestinationStore,
                           MemoryScheduleStore, MemorySendLog, PersonalDestination, Policy, Schedule, ScheduleAccess, run_due_schedules, run_schedule, send_artifact)
from bi_components.errors import Forbidden, Invalid, NotFound, QuotaExceeded, ScheduleError

from test_destinations import SLACK, Mine, create_chat_app, duckdb, engine

PAGE = '<source-api url="x"></source-api><output-teams></output-teams><output-slack></output-slack><output-email></output-email><score-card measure="revenue"></score-card>'


def at(text):
    return datetime.datetime.fromisoformat(text + "+00:00")


def made(**changes):
    return Schedule(**{"id": "one", "artifact": "a", "version": 1, "author": "ana", "deliveries": (), **changes})


class RecurrenceTest(unittest.TestCase):
    def test_the_next_and_the_due_occurrences_follow_the_time_zone(self):
        paris = made(time="08:00", timezone="Europe/Paris")
        self.assertEqual(paris.next(at("2026-12-22T06:59:00")), "2026-12-22T07:00:00Z")
        self.assertEqual(paris.next(at("2026-12-22T07:00:00")), "2026-12-23T07:00:00Z")
        self.assertEqual(paris.next(at("2026-07-01T00:00:00")), "2026-07-01T06:00:00Z")   # summer
        self.assertEqual(paris.due(at("2026-12-22T07:00:00")), "2026-12-22T07:00:00Z")
        self.assertEqual(paris.due(at("2026-12-22T06:59:59")), "2026-12-21T07:00:00Z")
        # Before the day of the server: Auckland is a day ahead
        self.assertEqual(made(time="00:30", timezone="Pacific/Auckland", every="week", weekdays=(3,)).next(at("2026-12-22T10:00:00")), "2026-12-22T11:30:00Z")

    def test_weekdays_day_of_the_month_and_cron(self):
        week = made(every="week", weekdays=(1, 7), time="09:05")
        self.assertEqual((week.next(at("2026-12-22T00:00:00")), week.cron()), ("2026-12-27T09:05:00Z", ("5 9 * * 1,0", "UTC")))
        month = made(every="month", day=28, timezone="Europe/Paris")
        self.assertEqual((month.next(at("2026-12-28T12:00:00")), month.cron()), ("2027-01-28T07:00:00Z", ("0 8 28 * *", "Europe/Paris")))
        self.assertEqual(made().cron(), ("0 8 * * *", "UTC"))

    def test_nothing_is_due_when_off_too_late_run_already_or_before_it_was_saved(self):
        now = at("2026-12-22T08:10:00")
        self.assertEqual(made().due(now), "2026-12-22T08:00:00Z")
        self.assertIsNone(made(on=False).due(now))
        self.assertIsNone(made(on=False).next(now))
        self.assertIsNone(made(since="2026-12-22T08:05:00Z").due(now))
        self.assertIsNone(made(last={"occurrence": "2026-12-22T08:00:00Z"}).due(now))
        self.assertIsNone(made(every="week", weekdays=(1,)).due(now))   # yesterday


class StoreTest(unittest.TestCase):
    def test_the_stores_keep_the_same_and_an_occurrence_is_taken_once(self):
        with tempfile.TemporaryDirectory() as folder:
            for store in (MemoryScheduleStore(), FileSystemScheduleStore(folder)):
                with self.subTest(type(store).__name__):
                    kept = store.save(made(id="", every="week", weekdays=(1, 3), deliveries=({"output": "email", "emails": ["a@x.com"]},)))
                    self.assertEqual(store.get(kept.id), kept)
                    store.record(kept.id, {"occurrence": "2026-12-21T08:00:00Z", "at": "x", "ok": True, "message": "Sent"})
                    store.save(replace(kept, on=False))
                    self.assertEqual((store.get(kept.id).last["ok"], store.get(kept.id).on), (True, False))   # a run and a change do not undo each other
                    self.assertEqual(([one.id for one in store.list("a")], store.list("b")), ([kept.id], []))
                    taken = []
                    threads = [threading.Thread(target=lambda: taken.append(store.claim(kept.id, "2026-12-23T08:00:00Z"))) for _ in range(8)]
                    [one.start() for one in threads], [one.join() for one in threads]
                    self.assertEqual(sorted(taken), [False] * 7 + [True])
                    self.assertTrue(store.claim(kept.id, "2026-12-28T08:00:00Z"))
                    self.assertEqual((store.delete(kept.id), store.get(kept.id), store.delete(kept.id)), (True, None, False))
        self.assertRaisesRegex(Invalid, "contract", lambda: Schedule.from_dict({**made().to_dict(), "contract": 99}))


class Base(unittest.TestCase):
    policy = Policy()

    def setUp(self):
        self.artifacts, self.destinations, self.schedules, self.log = MemoryArtifactStore(), MemoryDestinationStore(), MemoryScheduleStore(), MemorySendLog()
        self.people = {"ana": Mine(), "bob": Mine()}
        self.emails = []
        self.saved = ArtifactAccess(self.caller("ana")).save(Artifact(html=PAGE, title="Sales"))
        ArtifactAccess(self.caller("ana")).share(self.saved.id, "bob", "edit")
        self.asked = []

    def caller(self, who, **changes):
        def email_list(emails):
            self.emails.append(emails)
            return Mine()

        return Caller(**{"rights": {"country": [who]}, "user": who, "artifacts": self.artifacts, "destinations": self.destinations, "schedules": self.schedules,
                         "sends": self.log, "policy": self.policy, "email_list": email_list, "personal_destinations": [PersonalDestination("me", "Me", self.people[who])], **changes})

    def known(self, schedule):
        if schedule.author not in self.people:
            raise NotFound("this person has left")
        return self.caller(schedule.author)

    def plan(self, user="ana", deliveries=({"output": "teams", "destination": "me"},), **changes):
        kept = ScheduleAccess(self.caller(user)).save(self.saved.id, **{"version": 1, "deliveries": list(deliveries), **changes})
        self.schedules.save(replace(kept, since="2026-12-01T00:00:00Z"))
        return self.schedules.get(kept.id)

    def by_bob(self):
        return ArtifactAccess(self.caller("bob")).save(replace(self.saved, title="By Bob"))


class AccessTest(Base):
    def test_what_is_refused(self):
        access = ScheduleAccess(self.caller("ana"))
        mine = [{"output": "teams", "destination": "me"}]
        for changes, message in (({"every": "hour"}, "every"), ({"time": "25:00"}, "time"), ({"every": "week"}, "at least one day"), ({"every": "month", "day": 31}, "1 to 28"),
                                 ({"timezone": "Mars"}, "time zone"), ({"timezone": None}, "time zone"), ({"deliveries": []}, "1 to 20"), ({"deliveries": [{"output": "xlsx", "destination": "me"}]}, "no such output"),
                                 ({"deliveries": [{"output": "slack", "destination": "me"}]}, "does not go"), ({"deliveries": [{"output": "email", "emails": ["no"]}]}, "not an email")):
            with self.subTest(message), self.assertRaisesRegex(Invalid, message):
                access.save(self.saved.id, **{"version": None, "deliveries": mine, **changes})
        self.assertEqual(self.schedules.list(), [])
        reader = ScheduleAccess(self.caller("ana", user="eve", groups=("readers",)))
        self.assertRaises(NotFound, lambda: reader.list(self.saved.id))
        ArtifactAccess(self.caller("ana")).share(self.saved.id, "readers", "read")
        self.assertRaises(Forbidden, lambda: reader.list(self.saved.id))
        self.assertRaises(Forbidden, lambda: reader.save(self.saved.id, version=None, deliveries=mine))
        self.assertRaises(NotFound, lambda: ScheduleAccess(self.caller("ana", schedules=None)))

    def test_theirs_only_and_those_of_the_others_for_who_manages_them(self):
        ana, bob = ScheduleAccess(self.caller("ana")), ScheduleAccess(self.caller("bob"))
        hers, his = self.plan("ana"), self.plan("bob")
        ids = lambda access: {one.id for one in access.list(self.saved.id)}
        self.assertEqual((ids(ana), ids(bob)), ({hers.id, his.id}, {his.id}))
        for refused in (lambda: bob.get(hers.id), lambda: bob.turn(hers.id, False), lambda: bob.delete(hers.id)):
            self.assertRaises(NotFound, refused)
        self.assertEqual((ana.actions(his), ana.actions(hers)), (("turn", "delete"), ("edit", "turn", "delete")))
        mine = [{"output": "teams", "destination": "me"}]
        self.assertRaisesRegex(Forbidden, "with the rights of bob", lambda: ana.save(self.saved.id, version=None, schedule_id=his.id, deliveries=mine))
        # Suspended by Ana, whoever reads it knows; she or he enables it again
        self.assertEqual((ana.turn(his.id, False).suspended_by, bob.get(his.id).on), ("ana", False))
        self.assertEqual((ana.turn(his.id, True).suspended_by, ana.get(his.id).author), (None, "bob"))
        ana.turn(his.id, False)
        self.assertTrue(bob.turn(his.id, True).on)
        # Suspended by Bob: Ana deletes it, she does not enable it again
        bob.turn(his.id, False)
        self.assertEqual(ana.actions(ana.get(his.id)), ("delete",))
        self.assertRaisesRegex(Forbidden, "bob suspended", lambda: ana.turn(his.id, True))
        self.assertTrue(ana.delete(his.id))

    def test_the_action_schedule_is_refused(self):
        class Old(Policy):
            def actions(self, person, obj):
                return (*self.every(obj), "schedule")

        self.assertRaisesRegex(ValueError, "manage_schedules", lambda: Level("edit", "Editor", ("view", "send", "schedule")))
        self.assertRaisesRegex(ValueError, "manage_schedules", lambda: ArtifactAccess(self.caller("ana", policy=Old())).summary(self.saved.id))

    def test_the_step_of_the_time_is_that_of_the_host(self):
        class Every5(Policy):
            step = 5

            def schedule_time_step(self, person):
                return self.step

        policy = Every5()
        access = ScheduleAccess(self.caller("ana", policy=policy))
        mine = [{"output": "teams", "destination": "me"}]
        self.assertEqual(access.save(self.saved.id, version=None, deliveries=mine, time="08:10").time, "08:10")
        with self.assertRaisesRegex(Invalid, "by 5 minutes: 08:05"):
            access.save(self.saved.id, version=None, deliveries=mine, time="08:07")
        for policy.step in (0, 7, 90, "5", True):
            self.assertRaisesRegex(ValueError, "divisor of 60", access.time_step)

    def test_the_actions_follow_what_the_host_gives(self):
        actions = lambda **changes: ArtifactAccess(self.caller("ana", **changes)).summary(self.saved.id).actions
        self.assertLessEqual({"send", "manage_schedules", "email_list"}, set(actions()))
        self.assertFalse({"manage_schedules"} & set(actions(schedules=None)))
        self.assertIn("send", actions(schedules=None))
        self.assertEqual({"send", "manage_schedules"} & set(ArtifactAccess(self.caller("bob")).summary(self.saved.id).actions), {"send"})   # an editor
        self.assertNotIn("email_list", actions(email_list=None))
        self.assertFalse({"send", "email_list"} & set(actions(email_list=None, destinations=None, personal_destinations=())))
        self.assertNotIn("email_list", ArtifactAccess(self.caller("bob")).summary(self.saved.id).actions)   # not of an editor by default

    def test_a_quota_on_new_schedules(self):
        class Two(Policy):
            def check_quota(self, person, action, count):
                if action == "schedule" and len(person.schedules.list()) >= 1:
                    raise QuotaExceeded("One schedule at most")

        self.policy = Two()
        kept = self.plan()
        self.assertRaisesRegex(QuotaExceeded, "One schedule", self.plan)
        ScheduleAccess(self.caller("ana")).save(self.saved.id, version=None, schedule_id=kept.id, deliveries=[{"output": "teams", "destination": "me"}], time="10:00")
        self.assertEqual([one.time for one in self.schedules.list()], ["10:00"])

    def test_an_artifact_deleted_takes_its_schedules(self):
        self.plan()
        ArtifactAccess(self.caller("ana")).delete(self.saved.id)
        self.assertEqual(self.schedules.list(), [])


@unittest.skipIf(duckdb is None, "duckdb")
class RunTest(Base):
    NOW = at("2026-12-22T08:01:00")

    def run_it(self, now=None):
        return run_due_schedules(engine(self.asked), self.schedules, self.known, now=now or self.NOW)

    def test_sent_once_with_the_rights_of_the_author(self):
        kept = self.plan()
        [run] = self.run_it()
        self.assertEqual((run.error, [(one.action, one.rights_of, one.version, one.ok) for one in run.sends]), (None, [("scheduled_send", "ana", 1, True)]))
        self.assertEqual((len(self.people["ana"].sent), self.asked[0]), (1, {"country": ["ana"]}))
        self.assertEqual((self.run_it(), run_schedule(kept.id, engine(), self.schedules, self.known, now=self.NOW)), ([], []))
        self.assertEqual({key: self.schedules.get(kept.id).last[key] for key in ("occurrence", "ok", "message")}, {"occurrence": "2026-12-22T08:00:00Z", "ok": True, "message": "Sent to me"})
        self.assertEqual(len(self.log.list(self.saved.id)), 1)
        self.assertEqual(len(self.run_it(at("2026-12-23T08:01:00"))), 1)
        self.assertRaises(NotFound, lambda: run_schedule("none", engine(), self.schedules, self.known))

    def test_a_dashboard_script_asks_with_the_rights_of_the_author(self):
        script = "<h1 id='head'>Sales</h1><script type='dashboard'>const { rows } = await dashboard.query({ measures: ['%s'] }); document.getElementById('head').textContent = 'Total ' + rows.length;</script>"
        self.saved = ArtifactAccess(self.caller("ana")).save(replace(self.saved, html=script % "revenue" + PAGE))
        self.plan(version=None)
        [run] = self.run_it()
        self.assertEqual((run.error, len(self.people["ana"].sent), self.asked), (None, 1, [{"country": ["ana"]}] * len(self.asked)))
        self.assertEqual(len(self.asked), 2)
        self.assertIn("Total 1", json.dumps(self.people["ana"].sent[0].payload))
        # Refused by the engine: nothing is sent
        self.saved = ArtifactAccess(self.caller("ana")).save(replace(self.saved, html=script % "salary" + PAGE))
        self.plan(version=None)
        self.assertTrue(all(run.error for run in self.run_it(at("2026-12-23T08:01:00"))))
        self.assertEqual(len(self.people["ana"].sent), 1)

    def test_two_schedulers_at_once_send_once(self):
        kept = self.plan()
        self.schedules.claim(kept.id, "2026-12-22T08:00:00Z")   # the other has it
        self.assertEqual((self.run_it(), self.people["ana"].sent), ([], []))

    def test_the_latest_version_or_the_one_chosen_whoever_wrote_it(self):
        latest, frozen = self.plan(version=None), self.plan(version=1)
        self.by_bob()
        self.assertEqual({run.schedule.id: [(one.version, one.rights_of) for one in run.sends] for run in self.run_it()}, {latest.id: [(2, "ana")], frozen.id: [(1, "ana")]})

    def test_a_reader_schedules_with_their_rights_what_they_may_send(self):
        class Readers(Policy):
            artifact_levels = (Level("edit", "Editor", ("view", "edit", "restore", "send")), Level("read", "Reader", ("view", "send")))

        self.policy = Readers()
        ArtifactAccess(self.caller("ana")).share(self.saved.id, "bob", "read")
        kept = self.plan("bob", version=None)
        self.assertEqual([(one.person, one.rights_of, one.ok) for one in self.run_it()[0].sends], [("bob", "bob", True)])
        self.assertIn("Scheduled by bob", json.dumps(self.people["bob"].sent[0].payload))
        ArtifactAccess(self.caller("ana")).unshare(self.saved.id, "bob")
        self.assertEqual([one.error.code for one in self.run_it(at("2026-12-23T08:01:00"))], ["artifact"])
        self.assertEqual(kept.author, "bob")

    def test_what_fails_is_said_by_a_typed_error_kept_and_logged(self):
        shared = DestinationAccess(self.caller("ana")).add("Sales", "slack", SLACK)
        kept = self.plan(deliveries=[{"output": "slack", "destination": shared.id}, {"output": "teams", "destination": "me"}])
        self.destinations.delete(shared.id)
        with self.assertRaisesRegex(ScheduleError, "The destination Sales was deleted") as caught:
            run_schedule(kept.id, engine(), self.schedules, self.known, now=self.NOW)
        self.assertEqual((caught.exception.code, caught.exception.schedule_id, len(self.people["ana"].sent)), ("destination", kept.id, 1))   # the other left
        self.assertFalse(self.schedules.get(kept.id).last["ok"])
        self.assertEqual([one.ok for one in self.log.list(self.saved.id)], [True, False])
        day = lambda number: at(f"2026-12-{number}T08:01:00")
        self.people["ana"].fails = True
        self.assertEqual([one.error.code for one in self.run_it(day(23))], ["destination"])
        self.assertNotIn("verysecret", json.dumps([one.to_dict() for one in self.log.records]))
        self.schedules.save(replace(self.schedules.get(kept.id), deliveries=({"output": "teams", "destination": "me", "name": "Me", "personal": True},)))
        self.assertEqual([one.error.code for one in self.run_it(day(24))], ["send"])
        ana = self.people.pop("ana")
        self.assertEqual([(one.error.code, str(one.error)) for one in self.run_it(day(25))], [("author", "ana, whose rights it is sent with: this person has left")])
        self.people["ana"] = ana
        ArtifactAccess(self.caller("ana")).transfer(self.saved.id, "bob")
        ArtifactAccess(self.caller("bob")).share(self.saved.id, "ana", "read")
        self.assertEqual([one.error.code for one in self.run_it(day(26))], ["author"])
        ArtifactAccess(self.caller("bob")).unshare(self.saved.id, "ana")
        self.assertEqual([one.error.code for one in self.run_it(day(27))], ["artifact"])

    def test_an_output_removed_from_the_page(self):
        self.plan(version=None)
        ArtifactAccess(self.caller("ana")).save(replace(self.saved, html=PAGE.replace("<output-teams></output-teams>", "")))
        self.assertEqual([one.error.code for one in self.run_it()], ["output"])

    def test_a_host_that_answers_someone_else_sends_nothing(self):
        self.plan()
        [run] = run_due_schedules(engine(), self.schedules, lambda schedule: self.caller("bob"), now=self.NOW)
        self.assertEqual((run.error.code, self.people["bob"].sent), ("send", []))

    def test_a_list_of_emails_validated_when_given_and_at_each_send(self):
        class Company(Policy):
            domain = "x.com"

            def validate_recipients(self, person, emails):
                if any(not one.endswith("@" + self.domain) for one in emails):
                    raise Invalid("Only addresses of the company")

        self.policy = Company()
        to = {"output": "email", "emails": ["a@x.com", "b@x.com", "a@x.com"]}
        self.assertRaisesRegex(Invalid, "Only addresses", lambda: self.plan(deliveries=[{"output": "email", "emails": ["a@y.com"]}]))
        self.assertRaises(Forbidden, lambda: self.plan("bob", deliveries=[to]))
        [sent] = send_artifact(self.caller("ana"), engine(), self.saved.id, [to])
        self.assertEqual((sent.ok, sent.destination_name, self.emails), (True, "2 addresses", [["a@x.com", "b@x.com"]]))
        self.assertNotIn("@", sent.destination_name + sent.destination)
        self.plan(deliveries=[to])
        self.assertEqual([one.error for one in self.run_it()], [None])
        Company.domain = "z.com"
        self.assertEqual([(one.error.code, str(one.error)) for one in self.run_it(at("2026-12-23T08:01:00"))], [("destination", "Only addresses of the company")])


@unittest.skipIf(create_chat_app is None or duckdb is None, "the chat extra or duckdb is not installed")
class RouteTest(Base):
    def client(self, user):
        from starlette.testclient import TestClient


        async def model(**_):
            return {}

        return TestClient(create_chat_app(engine(), model, caller=lambda _request: self.caller(user)))

    def test_the_routes(self):
        ana, bob = self.client("ana"), self.client("bob")
        shared = DestinationAccess(self.caller("ana")).add("Sales", "slack", SLACK)
        path = f"/api/artifacts/{self.saved.id}"
        when = {"every": "week", "weekdays": [1, 5], "time": "08:30", "timezone": "Europe/Paris"}
        answer = ana.post(f"{path}/schedules", json={"version": 1, **when, "deliveries": [{"output": "slack", "destination": shared.id}], "engine": "x"})
        self.assertEqual(answer.status_code, 200, answer.text)
        kept = answer.json()
        self.assertEqual((kept["author"], kept["version"], kept["weekdays"], kept["deliveries"][0]["name"], kept["actions"], kept["suspended_by"]), ("ana", 1, [1, 5], "Sales", ["edit", "turn", "delete"], None))
        self.assertTrue(kept["next"])
        self.assertEqual(ana.get(f"{path}/schedules").json(), {"schedules": [kept], "time_step": 1})
        self.assertEqual(ana.post(f"{path}/schedules", json={"version": 1, **when}).status_code, 400)
        self.assertEqual(ana.post(f"{path}/schedules", json=when).status_code, 400)
        self.assertTrue(ana.get(f"{path}/versions").json()["schedules"])
        self.assertEqual((bob.get(f"{path}/schedules").json()["schedules"], bob.patch(f"/api/schedules/{kept['id']}", json={"on": False}).status_code), ([], 404))
        self.assertEqual(ana.patch(f"/api/schedules/{kept['id']}", json={"version": 2}).status_code, 400)
        self.assertEqual(ana.post(f"{path}/schedules", json={"id": kept["id"], "version": None, **when, "deliveries": [{"output": "slack", "destination": shared.id}]}).json()["version"], None)
        self.assertIsNone(ana.patch(f"/api/schedules/{kept['id']}", json={"on": False}).json()["next"])
        self.assertEqual(ana.patch(f"/api/schedules/{kept['id']}", json={}).status_code, 400)
        changed = ana.post(f"{path}/schedules", json={"id": kept["id"], "version": 1, "every": "day", "time": "09:00", "timezone": "UTC", "deliveries": [{"output": "teams", "destination": "me"}]})
        self.assertEqual((changed.json()["id"], changed.json()["every"], changed.json()["on"]), (kept["id"], "day", False))
        self.assertEqual((ana.delete(f"/api/schedules/{kept['id']}").json(), ana.delete(f"/api/schedules/{kept['id']}").status_code), ({"deleted": True}, 404))

    def test_the_artifacts_by_output_and_by_destination(self):
        ana, bob = self.client("ana"), self.client("bob")
        other = ArtifactAccess(self.caller("ana")).save(Artifact(html="<score-card></score-card><output-xlsx></output-xlsx>", title="Other"))
        shared = DestinationAccess(self.caller("ana")).add("Sales", "slack", SLACK)
        self.plan(deliveries=[{"output": "slack", "destination": shared.id}, {"output": "teams", "destination": "me"}])
        ids = lambda client, query: [one["id"] for one in client.get(f"/api/artifacts?{query}").json()["artifacts"]]
        self.assertEqual((ids(ana, "output=xlsx"), ids(ana, "output=teams"), ids(ana, "output=png")), ([other.id], [self.saved.id], []))
        self.assertEqual((ids(ana, f"destination={shared.id}"), ids(ana, "destination=me"), ids(bob, "destination=me")), ([self.saved.id], [self.saved.id], []))
        self.assertEqual(ids(ana, f"destination={shared.id}&output=xlsx"), [])
        self.assertEqual(bob.get(f"/api/artifacts?destination={shared.id}").status_code, 404)

    def test_what_the_window_of_a_send_reads(self):
        found = self.client("ana").get(f"/api/artifacts/{self.saved.id}/send").json()
        self.assertLessEqual({"send", "manage_schedules", "email_list"}, set(found["actions"]))
        self.assertEqual((found["directory"], found["schedules"], found["editors"]), (False, True, ["bob"]))
        self.assertEqual((found["may_add"], [one["id"] for one in found["kinds"]]), (True, ["teams", "slack", "google_chat"]))
        self.assertIn("no test", self.client("ana").post(f"/api/artifacts/{self.saved.id}/send", json={"test": True, "deliveries": [{"output": "teams", "destination": "me"}]}).text)

    def test_the_sends_of_the_others_are_for_who_manages(self):
        to = [{"output": "teams", "destination": "me"}]
        for user in ("ana", "bob"):
            self.client(user).post(f"/api/artifacts/{self.saved.id}/send", json={"deliveries": to})
        seen = lambda user: [one["person"] for one in self.client(user).get(f"/api/artifacts/{self.saved.id}/send").json()["sends"]]
        self.assertEqual((seen("ana"), seen("bob")), (["bob", "ana"], ["bob"]))


if __name__ == "__main__":
    unittest.main()
