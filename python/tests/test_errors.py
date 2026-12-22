"""bi_components.errors: every exception of the package in one public module, each a BIComponentsError.

    python3 -m unittest discover python/tests
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

import bi_components  # noqa: E402
from bi_components import errors  # noqa: E402
from bi_components.errors import (  # noqa: E402
    BIComponentsError,
    ChannelError,
    MeasuresError,
    QueryError,
    RenderError,
    ViewError,
)


class ErrorsTest(unittest.TestCase):
    def test_one_module_one_base(self):
        self.assertEqual(errors.__all__, ["BIComponentsError", "QueryError", "ViewError", "MeasuresError", "ChannelError", "RenderError",
                                          "ArtifactError", "SkillError", "Forbidden", "NotFound", "Invalid", "QuotaExceeded", "Conflict", "ScheduleError"])
        for name in errors.__all__:
            with self.subTest(name):
                error = getattr(errors, name)
                self.assertTrue(issubclass(error, BIComponentsError))
                # Defined here, so a trace names bi_components.errors, never a private module
                self.assertEqual(error.__module__, "bi_components.errors")
        # What each was before, kept: a refused query or file is a ValueError, a failed render a RuntimeError
        self.assertTrue(issubclass(QueryError, ValueError) and issubclass(ViewError, QueryError))
        self.assertTrue(issubclass(MeasuresError, ValueError) and issubclass(ChannelError, ValueError))
        self.assertTrue(issubclass(RenderError, RuntimeError))
        self.assertEqual(ViewError("view-sql", "Refused").code, "view-sql")
        self.assertEqual(MeasuresError(["a", "b"]).errors, ["a", "b"])
        # What a store refuses: one family for artifacts and skills, each with its HTTP status
        for error, status in ((errors.Forbidden, 403), (errors.NotFound, 404), (errors.Invalid, 422)):
            self.assertTrue(issubclass(error, errors.ArtifactError) and issubclass(error, errors.SkillError) and issubclass(error, ValueError))
            self.assertEqual(error.status, status)

    def test_the_root_gives_query_error_and_the_base(self):
        self.assertIs(bi_components.QueryError, QueryError)
        self.assertIs(bi_components.BIComponentsError, BIComponentsError)
        self.assertIn("QueryError", bi_components.__all__)
        self.assertIn("BIComponentsError", bi_components.__all__)
        # The other modules use them, and do not list them as their own
        from bi_components import channels, measures, outputs, skills, spec, sql, views

        for module in (channels, measures, outputs, skills, spec, sql, views):
            with self.subTest(module.__name__):
                self.assertFalse(set(module.__all__) & set(errors.__all__))


if __name__ == "__main__":
    unittest.main()
