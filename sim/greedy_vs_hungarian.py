"""Stretch task: greedy matching vs the best overall (Hungarian) matching.
Needs:  pip install scipy numpy"""
import numpy as np
from scipy.optimize import linear_sum_assignment

# Rows = 2 surplus items, columns = 2 needs. Each cell = score of that pair.
scores = np.array([[100, 90],
                   [75, 0]])


def greedy(matrix):
    """Repeatedly take the highest remaining score, then remove its row and column."""
    m = matrix.astype(float).copy()
    total, pairs = 0.0, []
    for _ in range(min(m.shape)):
        r, c = np.unravel_index(np.argmax(m), m.shape)
        total += m[r, c]
        pairs.append((int(r), int(c)))
        m[r, :] = -1
        m[:, c] = -1
    return total, pairs


g_total, g_pairs = greedy(scores)
rows, cols = linear_sum_assignment(scores, maximize=True)
h_total = scores[rows, cols].sum()

print("Greedy    :", g_pairs, "total =", g_total)            # total = 100
print("Hungarian :", list(zip(rows.tolist(), cols.tolist())), "total =", h_total)  # 165
