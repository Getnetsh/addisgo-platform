package instrumented;
import equiv.checking.symbex.UnInterpreted;
public class SolutionV2 {
    public static int ardiffObserveString(int[] ardiffCodeUnits) {
        String ardiffText = null;
        if (ardiffCodeUnits != null) {
            char[] units = new char[ardiffCodeUnits.length];
            for (int i = 0; i < units.length; i++) {
                units[i] = (char) (ardiffCodeUnits[i] + 32);
            }
            ardiffText = new String(units);
        }
        return update(ardiffText);
    }
    public static int update(String text) {
return text != null && text.equals("ba") ? 1 : 0;
}
}
