// Quyết định verify-gate bật hay tắt theo skill vừa được gọi:
//   - user gõ /skill      → UserPromptExpansion (không đi qua tool Skill);
//   - Claude tự gọi skill → PostToolUse của tool Skill.
'use strict';

const PLUGIN_PREFIX = /^dev-kit:/;
const GATED_SKILLS = new Set(['execute-plan', 'fix-bug', 'run-task']);
// Claude có thể tự gọi các skill này giữa chừng (các bước của run-task, review cuối của execute-plan,
// commit khi user yêu cầu) → không tắt gate.
const HELPER_SKILLS = new Set(['commit', 'code-review', 'check-spec', 'write-plan', 'recheck-spec']);

function typedSkill(input) {
  return input.expansion_type === 'slash_command' ? input.command_name : null;
}

function calledSkill(input) {
  // Skill do subagent gọi không đổi việc mà phiên chính đang làm.
  if (input.agent_id || input.tool_name !== 'Skill') return null;
  return input.tool_input?.skill;
}

// true = bật, false = tắt, null = giữ nguyên.
function gateChange(input) {
  const typed = input.hook_event_name === 'UserPromptExpansion';
  const skill = typed ? typedSkill(input) : calledSkill(input);
  if (!skill) return null;
  const name = skill.replace(PLUGIN_PREFIX, '');
  if (GATED_SKILLS.has(name)) return true;
  return !typed && HELPER_SKILLS.has(name) ? null : false;
}

module.exports = { gateChange };
