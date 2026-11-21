package instrumented;
import equiv.checking.symbex.UnInterpreted;
public class ISolutionV1ARDiff{
 public static int snippet() { return "a b".length(); }
public static int snippet_sym(int Unp_unused){
return snippet();
}
public static void main(String[] args){
ISolutionV1ARDiff temp = new ISolutionV1ARDiff();
temp.snippet_sym(0);
}
}
