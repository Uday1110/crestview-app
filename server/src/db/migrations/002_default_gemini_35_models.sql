UPDATE rule_versions
SET content = replace(
  replace(content, '"gemini-2.5-flash-lite"', '"gemini-3.5-flash"'),
  '"gemini-2.5-flash"',
  '"gemini-3.5-flash-lite"'
)
WHERE id = 'rv-prompts-1' AND content LIKE '%gemini-2.5-flash%';
