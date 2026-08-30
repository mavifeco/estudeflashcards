import re

def get_props(filename, component_name):
    with open(filename, 'r', encoding='utf-8') as f:
        text = f.read()
    
    # Matches `const ComponentName = memo(({ prop1, prop2 }) => (`
    m = re.search(r'memo\(\(\{\s*(.*?)\s*\}\)', text, re.DOTALL)
    if not m:
        return set()
    props_str = m.group(1)
    props = [p.strip() for p in props_str.split(',') if p.strip()]
    return set(props)

def get_passed_props(filename, component_name):
    with open(filename, 'r', encoding='utf-8') as f:
        text = f.read()
    
    # Matches `<ComponentName prop1={...} prop2={...}`
    pattern = rf'<{component_name}\s+([^>]*?)/?>'
    m = re.search(pattern, text, re.DOTALL)
    if not m:
        return set()
    props_str = m.group(1)
    props = re.findall(r'(\w+)=', props_str)
    return set(props)

# Check CardsTab
cards_tab_props = get_props(r'C:\Users\Marcos\OneDrive\Projetos\Github\estudeflashcards\src\components\tabs\CardsTab.jsx', 'CardsTab')
cards_passed_props = get_passed_props(r'C:\Users\Marcos\OneDrive\Projetos\Github\estudeflashcards\src\App.jsx', 'CardsTab')

print("CardsTab missing props (defined but not passed):", cards_tab_props - cards_passed_props)
print("CardsTab extra props (passed but not defined):", cards_passed_props - cards_tab_props)

# Check StudyTab
study_tab_props = get_props(r'C:\Users\Marcos\OneDrive\Projetos\Github\estudeflashcards\src\components\tabs\StudyTab.jsx', 'StudyTab')
study_passed_props = get_passed_props(r'C:\Users\Marcos\OneDrive\Projetos\Github\estudeflashcards\src\App.jsx', 'StudyTab')

print("StudyTab missing props (defined but not passed):", study_tab_props - study_passed_props)
print("StudyTab extra props (passed but not defined):", study_passed_props - study_tab_props)
