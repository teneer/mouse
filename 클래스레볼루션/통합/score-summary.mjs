export function scoreSummary(s) {
  const students = s.students.filter(x => !x.trashed);
  return {
    eggs: s.growth.eggs,
    groups: s.groups.map((g) => {
      const members = students.filter((x) => x.groupId === g.id),
        sum = members.reduce((a, x) => a + (Number(x.score) || 0), 0);
      return {
        id: g.id,
        name: g.name,
        score:
          (s.wbScoreboard.baseGroupMode === "avg"
            ? Math.floor(sum / (members.length || 1))
            : sum) + Number(s.wbScoreboard.specialGroupScores[g.id] || 0),
      };
    }),
  };
}
