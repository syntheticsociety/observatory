import pandas as pd
import pytest

from ipums_prepare import mask_unknowns
from train_model import add_questions, adults, age_marginal, build_uniq_vals, choose_feature_columns


def test_unknown_answers_do_not_remove_people():
    data = mask_unknowns(pd.DataFrame({"EMPSTAT": [0, 3, 9], "PERWT": [1, 2, 3]}))
    assert data["PERWT"].tolist() == [1, 2, 3]
    assert data["EMPSTAT"].dropna().tolist() == [0, 3]
    assert build_uniq_vals("EMPSTAT", [0, 3], {"EMPSTAT": {"3": "Inactive"}}) == [None, "Inactive"]


@pytest.mark.parametrize(
    "iso,code,weight,end", [("GBR", 17, 5, 19), ("FIN", 18, 6, 20), ("IRL", 17, 4, 19), ("USA", 18, 10, 18)]
)
def test_first_adult_age_band(iso, code, weight, end):
    frame = pd.DataFrame({"AGE": [None, 12, code, 37], "PERWT": [10] * 4})
    df, weights = adults(iso, frame)
    assert list(df.AGE) == [18, 37]
    assert list(weights) == [weight, 10]
    marginal = age_marginal(iso, [18], [1.0])
    assert marginal["uniqVals"] == list(range(18, end + 1))
    assert marginal["probs"] == [1 / (end - 17)] * (end - 17)


def test_age_shares_split_only_closed_bands():
    age = age_marginal("GBR", [37, 95], [0.9, 0.1])
    assert age["uniqVals"] == [*range(30, 45), 95]
    assert age["probs"] == pytest.approx([0.06] * 15 + [0.1])


def test_house_size_includes_children_and_hides_split_units():
    df = pd.DataFrame(
        {
            "AGE": [9, 42, 21, 35],
            "PERWT": [1, 8, 1, 1],
            "GQ": [10, 10, 10, 29],
            "PERSONS": [2, 2, 6, 1],
            "AUTOS": [7, 7, 0, 9],
            "URBAN": [1, 1, None, None],
        }
    )
    df, weights = adults("MEX", df)
    labels = {}
    add_questions("MEX", df, labels)
    assert list(df.PERSONS) == [2, 5, 0]
    assert build_uniq_vals("AUTOS", [0, 7, 9], labels) == ["No", "Yes", None]
    assert choose_feature_columns(df, weights) == ["AGE", "AUTOS", "PERSONS"]
